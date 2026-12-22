import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SILENCE_MS, interruptionText, isSilence, silenceText } from "./gaps.js";
import { transitionText } from "./log.js";
import { count } from "./markdown.js";
import { reached } from "./night-summary.js";
import { duration, timeOfDay } from "./time.js";

const TICK_MS = 60_000;
const HEARTBEAT_MS = 10 * 60_000;

const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/** Calls `work` every `ms`, without keeping the process alive. Returns the function that stops it. */
function everyInterval(ms, work) {
  const timer = setInterval(work, ms);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * Writes runs/<night>/night.log, one timestamped line per event, with a heartbeat every 10 minutes.
 *
 * What a restart needs is in the store under night:<night>: the cycle, the last status change that was logged, the last
 * sign of life (`aliveAt`, at most a minute old) and the `gaps` when the crew wasn't at work. A line is written before
 * the store says so, so a kill in between can repeat a line but never lose one.
 */
export class NightEvents {
  #store;
  #runsDir;
  #now;
  #every;
  #print;
  #night;
  #agent;
  #stopTicking;
  #warned = false;
  #errors = new Map();

  constructor({ store, runsDir, print, now = () => new Date(), every = everyInterval }) {
    this.#store = store;
    this.#runsDir = runsDir;
    this.#now = now;
    this.#every = every;
    this.#print = print;
    store.subscribe(() => this.#safely(() => this.#touch()));
  }

  /** Everything the store knows about the open night. */
  get state() {
    return { cycle: 0, gaps: [], ...this.#store.getScanState(`night:${this.#night}`) };
  }

  #save(patch) {
    this.#store.setScanState(`night:${this.#night}`, { ...this.state, ...patch });
  }

  #time() {
    return this.#now().toISOString();
  }

  /** For calls from a timer or a status change, where an error here must not reach the crew's own work. */
  #safely(work) {
    if (this.#night === undefined) return;
    try {
      work();
    } catch (error) {
      this.#warn(error);
    }
  }

  #warn(error) {
    if (!this.#warned) this.#print(`log: couldn't write night.log: ${error.message}`);
    this.#warned = true;
  }

  #append(at, message) {
    try {
      const dir = join(this.#runsDir, this.#night);
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, "night.log"), `${at} ${message}\n`);
    } catch (error) {
      this.#warn(error);
    }
  }

  /** A kill can leave half a line at the end of the file. */
  #endCutOffLine() {
    const file = join(this.#runsDir, this.#night, "night.log");
    try {
      if (existsSync(file) && !/(^|\n)$/.test(readFileSync(file, "utf8"))) appendFileSync(file, "\n");
    } catch (error) {
      this.#warn(error);
    }
  }

  /** Writes the status changes that aren't in the log yet, also those made by a command in another process. */
  #logTransitions() {
    const { loggedSeq, afterSeq } = this.state;
    const transitions = this.#store.transitionsAfter(loggedSeq ?? afterSeq);
    if (transitions.length === 0) return;
    for (const transition of transitions) this.#append(transition.at, transitionText(transition.finding_id, transition));
    this.#save({ loggedSeq: transitions.at(-1).seq });
  }

  /** Notes a sign of life. If the last one is long ago, the process was there but got no time to run. */
  #touch() {
    const at = this.#time();
    const { aliveAt = at, gaps } = this.state;
    const gap = { from: aliveAt, to: at, restarted: false };
    if (isSilence(gap)) {
      this.#append(at, silenceText(gap));
      this.#save({ gaps: [...gaps, gap] });
    }
    this.#save({ aliveAt: at });
    this.#logTransitions();
  }

  #write(message) {
    if (this.#night === undefined) return;
    this.#touch();
    this.#append(this.#time(), message);
  }

  #openCounts() {
    const { length: toFix } = this.#store.list("new", "retry", "in_progress");
    const { length: atGate } = this.#store.list("pending_gate");
    const { length: toApprove } = this.#store.list("awaiting_approval");
    return `${toFix} to fix, ${atGate} waiting for the gate, ${toApprove} waiting for approval`;
  }

  /** Called when a night opens in this process, whether it's new or resumed. */
  open(night) {
    if (this.#night === night) return;
    this.#night = night;
    this.#warned = false;
    this.#errors.clear();
    this.#stopTicking?.();
    this.#stopTicking = this.#every(TICK_MS, () => this.tick());
  }

  started() {
    const at = this.#time();
    this.#append(at, `night ${this.#night} started`);
    this.#save({ aliveAt: at, heartbeatAt: at });
  }

  /**
   * Called when a new process takes over a night. `runs` are the night's Omega runs so far. `restart` is set when the
   * supervisor started this process after the last one exited, as { code, exitedAt }.
   */
  resumed(runs, restart) {
    if (this.state.endedAt !== undefined) return; // Only its summary is missing.
    this.#endCutOffLine();
    this.#logTransitions();
    const { aliveAt, startedAt, gaps } = this.state;
    const to = this.#time();
    // Nights from before the crew noted signs of life have Omega's, which it saves with every run.
    // The supervisor knows when the last process exited. Otherwise its last sign of life is the best guess.
    const from = restart?.exitedAt ?? aliveAt ?? runs.map(({ updatedAt }) => updatedAt).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? startedAt;
    const inProgress = this.#store.list("in_progress").map(({ id }) => id);
    const gap = { from, to, restarted: true, ...(restart ? { automatic: { code: restart.code } } : {}), inProgress, repeated: [] };
    if (isSilence(gap)) this.#append(to, silenceText(gap));
    if (restart) this.#append(to, `crew process exited with code ${restart.code} at ${timeOfDay(from)}, restarted automatically at ${timeOfDay(to)}`);
    const cycle = Math.max(1, runs.filter(({ agent, status }) => agent.id === "scanner" && status !== "queued").length);
    this.#append(to, `RESUMED night ${this.#night} at cycle ${cycle}; ${inProgress.length} finding(s) in progress recovered`);
    this.#save({ cycle, aliveAt: to, gaps: [...gaps, gap] });
  }

  /** Each run of the Scanner begins a cycle, except one that continues after a restart. */
  agentStarted({ id, agent }) {
    this.#agent = agent.name;
    const { cycle, cycleRunId } = this.state;
    if (agent.id === "scanner" && id !== cycleRunId) {
      if (cycleRunId !== undefined) this.#endCycle();
      const next = cycleRunId === undefined ? 1 : cycle + 1;
      this.#write(`cycle ${next} started: ${this.#openCounts()}`);
      this.#save({ cycle: next, cycleRunId: id, cycleSeq: this.#store.lastTransitionSeq() });
    }
    this.#write(`${agent.name} started`);
  }

  #endCycle() {
    const { cycle, cycleSeq, afterSeq } = this.state;
    const transitions = this.#store.transitionsAfter(cycleSeq ?? afterSeq);
    const counts = [["found", "new"], ["merged", "done"], ["failed", "failed"], ["sent back", "retry"], ["sent to you", "needs_human"]];
    const results = counts.map(([label, status]) => `${reached(transitions, status)} ${label}`).join(", ");
    this.#write(`cycle ${cycle} ended: ${results}. Now ${this.#openCounts()}`);
  }

  /** The same error again within 10 minutes isn't written: an API that is down fails on every poll. */
  error(message) {
    const at = this.#now().getTime();
    if (at - (this.#errors.get(message) ?? -Infinity) < HEARTBEAT_MS) return;
    this.#errors.set(message, at);
    this.#write(`ERROR ${oneLine(message)}`);
  }

  /** Runs `work`, which is one Tirion run, and writes when it started, when it ended and how long it took. */
  async timeTirion(label, work) {
    const startedAt = this.#now().getTime();
    const took = () => duration(this.#now().getTime() - startedAt);
    this.#write(`Tirion started: ${label}`);
    try {
      const outcome = await work();
      this.#write(`Tirion ended: ${label}, after ${took()}${outcome?.gaveUp ? `, ${oneLine(outcome.gaveUp)}` : ""}`);
      return outcome;
    } catch (error) {
      this.#write(`Tirion failed: ${label}, after ${took()}: ${oneLine(error.message)}`);
      throw error;
    }
  }

  /** The Fixer started an attempt again. It counts only if the last restart is what cut it off. */
  attemptRepeated(id) {
    if (this.#night === undefined) return;
    const { gaps } = this.state;
    const last = gaps.findLast(({ restarted }) => restarted);
    if (!last?.inProgress.includes(id) || last.repeated.includes(id)) return;
    last.repeated.push(id);
    this.#save({ gaps });
  }

  /** Called every minute. */
  tick() {
    this.#safely(() => {
      this.#touch();
      const at = this.#time();
      const { cycle, heartbeatAt } = this.state;
      if (heartbeatAt !== undefined && Date.parse(at) - Date.parse(heartbeatAt) < HEARTBEAT_MS) return;
      this.#append(at, `heartbeat: cycle ${cycle}, ${this.#agent ?? "no agent"} at work, ${this.#openCounts()}`);
      this.#save({ heartbeatAt: at });
    });
  }

  finished() {
    this.#stopTicking?.();
    this.#stopTicking = undefined;
    if (this.state.endedAt === undefined) {
      this.#endCycle();
      const { startedAt, gaps } = this.state;
      const at = this.#time();
      // How many attempts each automatic restart cost is only known now.
      for (const [index, gap] of gaps.filter(({ automatic }) => automatic).entries()) this.#append(at, `automatic restart ${index + 1}: ${interruptionText(gap)}`);
      this.#append(at, `night ${this.#night} ended after ${duration(Math.max(0, Date.parse(at) - Date.parse(startedAt)))}, with ${count(gaps.length, "interruption")}`);
      this.#save({ endedAt: at });
    }
    this.#night = undefined;
    this.#agent = undefined;
  }
}

export { HEARTBEAT_MS, SILENCE_MS, TICK_MS };
