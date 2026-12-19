import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { replaceFile, writeNightFindingLogs } from "./log.js";
import { collectProblems, readChecks } from "./main-report.js";
import { renderNightSummary } from "./night-summary.js";
import { remainingErrors } from "./omega.js";

/**
 * Gives each night its own folder, runs/<night>/:
 *   summary.md     what happened and what is left for a person to do
 *   run.log        every line the crew printed during the night
 *   findings/      one log per finding that changed, with only this night's changes
 * A night that was cut off continues in the same folder. Failing to write here never stops the crew.
 */
export class NightLog {
  #config;
  #store;
  #runStore;
  #print;
  #night;

  constructor({ config, store, runStore, log }) {
    this.#config = config;
    this.#store = store;
    this.#runStore = runStore;
    this.#print = log;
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
    await this.#write();
  }

  /** Called at every start. Completes the summary of a night whose last agent finished just before the crew was killed. */
  async recover() {
    const night = this.#store.getScanState("open_night") ?? undefined;
    if (night === undefined) return;
    this.#night = night;
    await this.agentFinished();
  }

  /** Called after each agent of a night, once its hand-off is queued. */
  async agentFinished() {
    const finished = await this.#write();
    if (!finished) return;
    this.log(`summary: see ${join(this.#dir(), "summary.md")}`);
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
      mkdirSync(this.#dir(), { recursive: true });
      writeNightFindingLogs(join(this.#dir(), "findings"), transitions);
      const summary = renderNightSummary({
        night,
        running,
        startedAt,
        at: new Date().toISOString(),
        agents: runs.map(({ agent, status }) => `${agent.id} ${status}`),
        transitions,
        ...collectProblems(this.#store),
        errors: remainingErrors(runs),
        checks: readChecks(this.#store)
      });
      replaceFile(join(this.#dir(), "summary.md"), summary);
    } catch (error) {
      this.#print(`log: couldn't write the summary of ${night}: ${error.message}`);
    }
    return !running;
  }
}
