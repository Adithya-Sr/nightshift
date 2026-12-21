import { appendFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import { checkedPlaces } from "./fix-prs.js";
import { replaceFile, writeNightFindingLogs } from "./log.js";
import { collectProblems, readChecks } from "./main-report.js";
import { buildTasks, reached, renderNightSummary } from "./night-summary.js";
import { OmegaReports, reportFolder } from "./omega-report.js";
import { remainingErrors } from "./omega.js";

/** The fixes that failed during a night, as { problem, reason }, with the last reason of each. */
function failedFixes(transitions, { open, closed }) {
  const reasons = new Map(transitions.filter(({ to_status: to }) => to === "failed").map(({ finding_id: id, note }) => [id, note ?? "no reason recorded"]));
  return [...open, ...closed].filter(({ id }) => reasons.has(id)).map((problem) => ({ problem, reason: reasons.get(problem.id) }));
}

/**
 * Gives each night its own folder, runs/<night>/:
 *   summary.md     what happened and what is left for a person to do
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
  #night;
  #omegaReports;
  #omegaReport; // The path of the last report, if it could be written.

  constructor({ config, store, runStore, log }) {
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

  /** Called before each agent of a night starts. */
  async agentStarted(night) {
    const key = `night:${night}`;
    if (this.#store.getScanState(key) === undefined) {
      this.#store.setScanState(key, { startedAt: new Date().toISOString(), afterSeq: this.#store.lastTransitionSeq() });
    }
    this.#store.setScanState("open_night", night);
    this.#night = night;
    await this.#omegaReports.open(night);
    await this.#write();
  }

  /** Called at every start. Completes the summary of a night whose last agent finished just before the crew was killed. */
  async recover() {
    const night = this.#store.getScanState("open_night") ?? undefined;
    if (night === undefined) return;
    this.#night = night;
    await this.#omegaReports.open(night);
    await this.agentFinished();
  }

  /** Called after each agent of a night, once its hand-off is queued. */
  async agentFinished() {
    const finished = await this.#write();
    if (!finished) return;
    this.log(`summary: see ${join(this.#dir(), "summary.md")}`);
    if (this.#omegaReport !== undefined) this.log(`omega: report at ${this.#omegaReport}`);
    this.#omegaReports.close();
    this.#store.setScanState("open_night", null);
    this.#night = undefined;
  }

  /** Returns whether the night is over. */
  async #write() {
    const night = this.#night;
    const runs = (await this.#runStore.list()).filter(({ metadata }) => metadata?.night === night);
    const running = runs.some(({ status }) => status === "queued" || status === "running");
    try {
      const { startedAt, afterSeq } = this.#store.getScanState(`night:${night}`);
      const transitions = this.#store.transitionsAfter(afterSeq);
      const problems = collectProblems(this.#store);
      const errors = remainingErrors(runs);
      const places = checkedPlaces(this.#store, startedAt);
      const { baseBranch } = this.#config;
      // First, because it handles its own errors: one folder that can't be written doesn't cost the other.
      this.#omegaReport = await this.#omegaReports.write({
        night,
        runs,
        running,
        places,
        baseBranch,
        failures: failedFixes(transitions, problems),
        outcome: {
          found: reached(transitions, "new"),
          merged: reached(transitions, "done"),
          failed: reached(transitions, "failed"),
          sentToYou: reached(transitions, "needs_human"),
          open: problems.open.length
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
        at: new Date().toISOString(),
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
