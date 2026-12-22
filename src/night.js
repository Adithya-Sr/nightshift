import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  DurableRunController,
  DurableRunDueTaskScheduler,
  DurableRunWorker,
  omegaDurableTaskScheduleDueState,
  runDueOmegaDurableTaskSchedules
} from "@future-agi/omega-core";
import { createFixer } from "./agents/fixer.js";
import { createGatekeeper } from "./agents/gatekeeper.js";
import { createScanner } from "./agents/scanner.js";
import { NightLog } from "./night-log.js";
import { reportFolder } from "./omega-report.js";
import { NO_LESSONS, tracedLessons } from "./lessons.js";
import { createShift } from "./shift.js";
import { recordingTirion } from "./usage.js";
import { NO_TRACE, createRuntime, remainingErrors } from "./omega.js";

const DAY_MS = 86_400_000;
const WATCH_POLL_MS = 30_000;

/**
 * Omega's durable run controller, plus the one thing it leaves to its caller: a durable run records the
 * hand-off its agent made, but doesn't start the next agent. Here that becomes the next queued run.
 */
export class NightController extends DurableRunController {
  #agents;
  #log;
  #beforePoll;
  #onRunStart;
  #onRunEnd;

  constructor({ agents, store, log, trace = NO_TRACE, beforePoll = async () => {}, onRunStart = async () => {}, onRunEnd = async () => {} }) {
    super({ runtime: createRuntime(agents, trace), store, trace });
    this.#agents = new Map(agents.map(({ spec }) => [spec.id, spec]));
    this.#log = log;
    this.#beforePoll = beforePoll;
    this.#onRunStart = onRunStart;
    this.#onRunEnd = onRunEnd;
  }

  /** dispatchNext calls this, and runs the agent right after. */
  async claimNext(options) {
    const run = await super.claimNext(options);
    if (run !== undefined) await this.#onRunStart(run);
    return run;
  }

  /** DurableRunWorker calls this for every poll. */
  async dispatchNext(options) {
    await this.#beforePoll();
    const run = await super.dispatchNext(options);
    if (run?.status === "failed") this.#log(`omega: ${run.agent.id} run failed: ${run.error}`);
    if (run !== undefined) {
      await this.queueHandoff(run);
      await this.#onRunEnd(run);
    }
    return run;
  }

  /** Queues the run a finished run handed over to. Each run hands over once, however often this is called. */
  async queueHandoff({ id, status, agent, output, metadata }) {
    const handoff = output?.handoff;
    if (status !== "succeeded" || handoff === undefined) return;
    const queued = await this.submitIfAbsent(
      this.#agents.get(handoff.toAgentId),
      { input: handoff.reason },
      (records) => records.some((record) => record.metadata?.handoffFromRunId === id),
      {
        reason: `Handed over by ${agent.id}: ${handoff.reason}`,
        metadata: { night: metadata.night, handoffFromRunId: id, handoffFromAgentId: agent.id, handoffPayload: handoff.payload ?? {} }
      }
    );
    if (queued !== undefined) this.#log(`omega: ${agent.id} handed over to ${handoff.toAgentId}: ${handoff.reason}`);
  }

  /** Queues hand-offs that a crash cut off between the end of one run and the start of the next. */
  async recoverHandoffs() {
    for (const run of await this.store.list("succeeded")) await this.queueHandoff(run);
  }
}

const scheduleIdFor = (nightlyAt) => `nightly-${nightlyAt.replace(":", "")}`;

/**
 * The Omega schedule as of `now`. Its lastRunAt is the newest night whose scan succeeded, read from the
 * run store. When several nights were missed, only the latest is still due. Returns undefined before the
 * first `npm start`, which is when `start` saves the point to count from.
 */
async function nightlySchedule({ config, store, runStore }, now, start) {
  const scheduleId = scheduleIdFor(config.nightlyAt);
  let anchor = store.getScanState("schedule");
  if (anchor?.scheduleId !== scheduleId) {
    if (!start) return undefined;
    const today = Date.parse(`${now.toISOString().slice(0, 10)}T${config.nightlyAt}:00.000Z`);
    anchor = { scheduleId, from: today <= now.getTime() ? today : today - DAY_MS };
    store.setScanState("schedule", anchor);
  }
  const finished = (await runStore.list("succeeded"))
    .filter(({ metadata }) => metadata?.durableTaskScheduleId === scheduleId)
    .map(({ metadata }) => Date.parse(metadata.durableTaskScheduleDueState.nextRunAt))
    .filter(Number.isFinite);
  const last = Math.max(anchor.from, ...finished);
  const latestSlot = last + Math.floor((now.getTime() - last) / DAY_MS) * DAY_MS;
  return {
    scheduleId,
    taskId: "night",
    cadence: "daily",
    lastRunAt: new Date(latestSlot > last ? latestSlot - DAY_MS : last).toISOString()
  };
}

/**
 * Wires the three agents, the run store and the schedule together. `restart` is set when the supervisor restarted this
 * process, see supervisor.js. `now`, `sleep` and `every` (a timer) are for tests.
 */
export function createNight(crewCtx, { now = () => new Date(), watch = false, sleep, every, restart } = {}) {
  const nightLog = new NightLog({ ...crewCtx, now, every });
  // Every Tirion run is stored with its cost, unless the caller does that already.
  const recorded = recordingTirion({ store: crewCtx.store, now, log: crewCtx.log }, crewCtx);
  const ctx = {
    ...crewCtx,
    now,
    sleep,
    shift: createShift({ config: crewCtx.config, store: crewCtx.store, now }),
    log: nightLog.log,
    logError: nightLog.logError,
    onAttemptRepeated: (id) => nightLog.attemptRepeated(id),
    // Every recall and new lesson becomes an Omega trace event of the run that made it.
    lessons: tracedLessons(crewCtx.lessons ?? NO_LESSONS, (kind, data) => nightLog.traceMemory(kind, data)),
    tirion: (prompt, cwd, label, subject) => nightLog.timeTirion(label, () => recorded.tirion(prompt, cwd, label, subject)),
    tirionReview: (prompt, schema, cwd, label, subject) => nightLog.timeTirion(label, () => recorded.tirionReview(prompt, schema, cwd, label, subject))
  };
  const scanner = createScanner(ctx);
  const controller = new NightController({
    agents: [scanner, createFixer(ctx), createGatekeeper(ctx)],
    store: ctx.runStore,
    log: ctx.log,
    trace: nightLog.trace,
    onRunStart: (run) => nightLog.agentStarted(run),
    onRunEnd: async (run) => {
      ctx.updateReport?.();
      await nightLog.agentFinished(run);
    },
    beforePoll: watch ? () => queueNextNight() : undefined
  });
  const queue = new DurableRunDueTaskScheduler({
    controller,
    resolveRun: ({ nextEpochId }) => ({
      agent: scanner.spec,
      input: { input: `Start ${nextEpochId}.` },
      metadata: { night: nextEpochId }
    })
  });

  const queueNight = async (schedule, force) => {
    const at = now().toISOString();
    const { counts } = await runDueOmegaDurableTaskSchedules({ schedules: [schedule], queue, now: at, force });
    if (counts.queued > 0) ctx.log(`omega: queued a night (${force ? "started by hand" : schedule.scheduleId})`);
    return counts;
  };
  /** Queues tonight's run if Omega says it's due. Each night is queued once, or up to 3 times if its scan fails. */
  const queueDueNight = async () => queueNight(await nightlySchedule(ctx, now(), true), false);

  /** A long night can last past the next NIGHTLY_AT. Two nights at once would mix their logs, so the next one waits. */
  const queueNextNight = async () => {
    if ((ctx.store.getScanState("open_night") ?? null) === null) await queueDueNight();
  };

  // The crew lock proves that no other worker is alive, so any run still marked running was cut off.
  const worker = (options) => new DurableRunWorker({ controller, workerId: "nightshift", recoverStaleAfterMs: 1, ...options });

  return {
    controller,
    queueDueNight,

    /** Finishes an interrupted night, or runs a new one now. Returns the problems that were left at the end. */
    async runNow() {
      await controller.recoverHandoffs();
      await nightLog.recover(restart);
      const unfinished = [...(await ctx.runStore.list("queued")), ...(await ctx.runStore.list("running"))];
      if (unfinished.length > 0) ctx.log("omega: resuming the interrupted night");
      else await queueNight({ scheduleId: "by-hand", taskId: "night", cadence: "manual" }, true);
      const { runs } = await worker({ idleTimeoutMs: 0 }).run();
      return { errors: remainingErrors(runs) };
    },

    /** Runs every night as it falls due, until the process is stopped. */
    async watch() {
      await controller.recoverHandoffs();
      await nightLog.recover(restart);
      const { nextRunAt } = omegaDurableTaskScheduleDueState(await nightlySchedule(ctx, now(), true), now().toISOString());
      ctx.log(`omega: watching the schedule, next night at ${nextRunAt}`);
      // With maxRuns and no idle timeout, the worker keeps polling an empty queue.
      await worker({ maxRuns: Number.MAX_SAFE_INTEGER, pollIntervalMs: WATCH_POLL_MS }).run();
    }
  };
}

/** The latest night's chain of agents, and when the next one is due. */
export async function describeNights(ctx) {
  const runs = await ctx.runStore.list();
  const night = runs.at(-1)?.metadata?.night;
  const chain = runs.filter(({ metadata }) => metadata?.night === night).map(({ agent, status }) => `${agent.id} ${status}`);
  const now = new Date();
  const schedule = await nightlySchedule(ctx, now, false);
  const omegaReport = night === undefined ? undefined : join(ctx.config.omegaReportsDir, reportFolder(night), "report.md");
  return [
    night === undefined ? "No night has run yet." : `${night}: ${chain.join(" -> ")}`,
    ...(ctx.store.getScanState(`night:${night}`) === undefined ? [] : [`Summary: ${join(ctx.config.runsDir, night, "summary.md")}`]),
    ...(omegaReport !== undefined && existsSync(omegaReport) ? [`Omega report: ${omegaReport}`] : []),
    schedule === undefined
      ? "Nothing is scheduled until you run npm start."
      : `Next night: ${omegaDurableTaskScheduleDueState(schedule, now.toISOString()).nextRunAt} (while npm start is running)`
  ];
}
