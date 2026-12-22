import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import { costSection, costValue } from "./cost.js";
import { checkedPlaces } from "./fix-prs.js";
import { replaceFile, writeNightFindingLogs } from "./log.js";
import { collectProblems, readChecks } from "./main-report.js";
import { NO_LESSONS, lessonsUsed } from "./lessons.js";
import { morningSections } from "./morning.js";
import { NightEvents } from "./night-events.js";
import { buildTasks, reached, renderNightSummary } from "./night-summary.js";
import { OmegaReports, reportFolder } from "./omega-report.js";
import { remainingErrors } from "./omega.js";

/**
 * Gives each night its own folder, runs/<night>/:
 *   summary.md     what happened and what is left for a person to do
 *   night.log      one line per event, see night-events.js
 *   run.log        every line the crew printed during the night
 *   findings/      one log per finding that changed, with only this night's changes
 * Omega's own report and logs of the night go to omega-reports/, see omega-report.js.
 * A night that was cut off continues in the same folder. Failing to write here never stops the crew.
 */
export class NightLog {
  #config;
  #store;
  #runStore;
  #print;
  #now;
  #events;
  #lessons;
  #run; // The Omega run at work, for the trace events of its lessons.
  #night;
  #omegaReports;
  #omegaReport; // The path of the last report, if it could be written.

  constructor({ config, store, runStore, log, now = () => new Date(), every, lessons = NO_LESSONS }) {
    this.#now = now;
    this.#lessons = lessons;
    this.#events = new NightEvents({ store, runsDir: config.runsDir, print: log, now, every });
    this.#omegaReports = new OmegaReports({ reportsDir: config.omegaReportsDir, log });
    this.#config = config;
    this.#store = store;
    this.#runStore = runStore;
    this.#print = log;
  }

  /** The trace sink for Omega's runtime and run controller. */
  get trace() {
    return this.#omegaReports.trace;
  }

  #dir() {
    return join(this.#config.runsDir, this.#night);
  }

  /** Prints a line, and keeps it if a night is running. */
  log = (message) => {
    this.#print(message);
    if (this.#night === undefined) return;
    try {
      appendFileSync(join(this.#dir(), "run.log"), `${new Date().toISOString()} ${message}\n`);
    } catch (error) {
      this.#print(`log: couldn't write run.log: ${error.message}`);
    }
  };

  /** Prints an error, and keeps it in night.log too. */
  logError = (message) => {
    this.log(message);
    this.#events.error(message);
  };

  timeTirion(label, work) {
    return this.#events.timeTirion(label, work);
  }

  attemptRepeated(id) {
    this.#events.attemptRepeated(id);
  }

  /**
   * Records a use of Omega's memory, such as `memory.recalled`, as an event of the run at work in Omega's trace, so that
   * it is in omega-logs/timeline.log. Its time is the real time, like that of Omega's own events.
   */
  async traceMemory(kind, data) {
    const run = this.#run;
    if (run === undefined) return;
    await this.#omegaReports.trace.record({
      id: `memory-${randomUUID()}`,
      traceId: run.traceId,
      runId: run.id,
      kind,
      timestamp: new Date().toISOString(),
      data: { agentId: run.agent.id, ...data }
    });
  }

  /** Called before each agent of a night starts. The start time is stored first, because a timed night ends by it. */
  async agentStarted(run) {
    const { night } = run.metadata;
    const key = `night:${night}`;
    const isNew = this.#store.getScanState(key) === undefined;
    if (isNew) this.#store.setScanState(key, { startedAt: this.#now().toISOString(), afterSeq: this.#store.lastTransitionSeq() });
    this.#store.setScanState("open_night", night);
    // For reports/main.md, whose "Cost and value" covers the latest night.
    this.#store.setScanState("latest_night", night);
    this.#night = night;
    this.#run = run;
    this.#events.open(night);
    if (isNew) this.#events.started();
    this.#events.agentStarted(run);
    await this.#omegaReports.open(night);
    await this.#write();
  }

  async #runs() {
    return (await this.#runStore.list()).filter(({ metadata }) => metadata?.night === this.#night);
  }

  /**
   * Called at every start, before any agent. If a night is open, the crew was killed in it: this records the
   * interruption, and completes the summary if the night's last agent had already finished.
   */
  async recover(restart) {
    const night = this.#store.getScanState("open_night") ?? undefined;
    if (night === undefined) return;
    this.#night = night;
    this.#events.open(night);
    this.#events.resumed(await this.#runs(), restart);
    await this.#omegaReports.open(night);
    await this.agentFinished();
  }

  /** Called after each agent of a night, once its hand-off is queued. */
  async agentFinished(run) {
    if (run?.status === "failed") this.#events.error(`the ${run.agent.name} failed: ${run.error}`);
    const finished = await this.#write();
    if (!finished) return;
    this.#events.finished();
    this.log(`summary: see ${join(this.#dir(), "summary.md")}`);
    if (this.#omegaReport !== undefined) this.log(`omega: report at ${this.#omegaReport}`);
    this.#omegaReports.close();
    this.#store.setScanState("open_night", null);
    this.#night = undefined;
    this.#run = undefined;
  }

  /** The night's gaps, with how many of the findings each one cut off still wait to be picked up. */
  #gaps() {
    const isWaiting = (id, repeated) => !repeated.includes(id) && this.#store.get(id)?.status === "in_progress";
    return this.#events.state.gaps.map((gap) => ({ ...gap, unsettled: (gap.inProgress ?? []).filter((id) => isWaiting(id, gap.repeated)).length }));
  }

  /** Returns whether the night is over. */
  async #write() {
    const night = this.#night;
    const runs = await this.#runs();
    const at = this.#now().toISOString();
    const running = runs.some(({ status }) => status === "queued" || status === "running");
    try {
      const { startedAt, afterSeq } = this.#store.getScanState(`night:${night}`);
      const transitions = this.#store.transitionsAfter(afterSeq);
      const problems = collectProblems(this.#store);
      const errors = remainingErrors(runs);
      const places = checkedPlaces(this.#store, startedAt);
      const { baseBranch } = this.#config;
      const awaiting = problems.open.filter(({ finding }) => finding.status === "awaiting_approval").length;
      const learned = {
        // A memory store that can't be read costs this section, not the report.
        recorded: await this.#lessons.since(startedAt).catch(() => []),
        used: transitions.filter(({ lessons }) => lessons).map((change) => ({ findingId: change.finding_id, attempt: change.attempt, lessons: lessonsUsed(change) }))
      };
      // First, because it handles its own errors: one folder that can't be written doesn't cost the other.
      this.#omegaReport = await this.#omegaReports.write({
        night,
        runs,
        running,
        at,
        gaps: this.#gaps(),
        places,
        baseBranch,
        sections: morningSections({ store: this.#store, transitions, ...problems }),
        learned,
        cost: costSection(costValue({ store: this.#store, value: this.#config.value, since: startedAt }), this.#config.value),
        outcome: {
          found: reached(transitions, "new"),
          merged: reached(transitions, "done"),
          failed: reached(transitions, "failed"),
          sentToYou: reached(transitions, "needs_human"),
          awaiting,
          open: problems.open.length - awaiting
        },
        tasks: buildTasks({ open: problems.open, errors, running }).map(([title]) => title),
        summaryPath: relative(join(this.#config.omegaReportsDir, reportFolder(night)), join(this.#dir(), "summary.md")).replaceAll("\\", "/")
      });

      mkdirSync(this.#dir(), { recursive: true });
      writeNightFindingLogs(join(this.#dir(), "findings"), transitions);
      const summary = renderNightSummary({
        night,
        running,
        startedAt,
        at,
        agents: runs.map(({ agent, status }) => `${agent.id} ${status}`),
        transitions,
        ...problems,
        errors,
        places,
        baseBranch,
        checks: readChecks(this.#store)
      });
      replaceFile(join(this.#dir(), "summary.md"), summary);
    } catch (error) {
      this.#print(`log: couldn't write the summary of ${night}: ${error.message}`);
    }
    return !running;
  }
}
