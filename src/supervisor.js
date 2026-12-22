import { spawn } from "node:child_process";
import { join } from "node:path";
import { killTree } from "./proc.js";
import { FindingsStore } from "./store.js";
import { timeOfDay } from "./time.js";

/** How the supervisor tells a crew it starts again that this is an automatic restart, and why. */
export const RESTART_ENV = "NIGHTSHIFT_RESTART";

/** The restart a crew process was started for, as { code, exitedAt, count }, or undefined if a person started it. */
export function restartFromEnv(env = process.env) {
  try {
    const restart = JSON.parse(env[RESTART_ENV] ?? "null");
    return typeof restart?.exitedAt === "string" ? restart : undefined;
  } catch {
    return undefined;
  }
}

/** The night that is open in the findings store, if any. Only read while no crew process runs. */
export function openNightIn(dataDir) {
  const store = new FindingsStore(join(dataDir, "findings.sqlite"));
  try {
    return store.getScanState("open_night") ?? undefined;
  } finally {
    store.close();
  }
}

/**
 * Runs the crew as a child process and starts it again when it exits unexpectedly, after `restartDelayMs`, at most
 * `maxRestarts` times per night. The child resumes the same night from Omega's durable runs and the findings store.
 * Exit code 0 means the child finished by itself. `stop()` ends the child and everything it started, and nothing is
 * restarted after it. `run()` resolves with { status: "finished" | "stopped" | "gave_up", restarts }.
 */
export function createSupervisor({ command, args = [], env = {}, restartDelayMs, maxRestarts, readNight, log, now = () => new Date() }) {
  let child;
  let stopping = false;
  let wake;

  const start = (restart) => {
    const childEnv = { ...process.env, ...env };
    delete childEnv[RESTART_ENV];
    if (restart !== undefined) childEnv[RESTART_ENV] = JSON.stringify(restart);
    return new Promise((done) => {
      child = spawn(command, args, { env: childEnv, stdio: "inherit", windowsHide: true, detached: process.platform !== "win32" });
      child.once("error", (error) => {
        log(`supervisor: couldn't start the crew: ${error.message}`);
        done({ code: -1, signal: null });
      });
      child.once("exit", (code, signal) => done({ code, signal }));
    });
  };

  /** Waits, unless stop() comes first. */
  const pause = (ms) =>
    new Promise((done) => {
      const timer = setTimeout(done, ms);
      wake = () => {
        clearTimeout(timer);
        done();
      };
    });

  return {
    /** The crew process running now. */
    child: () => child,

    async run() {
      const perNight = new Map();
      let restarts = 0;
      let restart;
      for (;;) {
        const { code, signal } = await start(restart);
        child = undefined;
        if (stopping) return { status: "stopped", restarts };
        if (code === 0) return { status: "finished", restarts };
        const exitedAt = now().toISOString();
        const exit = code ?? signal;
        const night = readNight() ?? "no night";
        const count = (perNight.get(night) ?? 0) + 1;
        if (count > maxRestarts) {
          log(`supervisor: crew process exited with code ${exit} at ${timeOfDay(exitedAt)}. It was restarted ${maxRestarts} time(s) during ${night} already, so it isn't restarted again.`);
          return { status: "gave_up", restarts };
        }
        perNight.set(night, count);
        log(`supervisor: crew process exited with code ${exit} at ${timeOfDay(exitedAt)}, restarting it in ${restartDelayMs / 1000} s (${count} of ${maxRestarts} for ${night})`);
        await pause(restartDelayMs);
        if (stopping) return { status: "stopped", restarts };
        restarts += 1;
        restart = { code: exit, exitedAt, count };
      }
    },

    stop() {
      if (stopping) return;
      stopping = true;
      log("supervisor: stopping the crew");
      wake?.();
      if (child?.exitCode === null && child.signalCode === null) killTree(child);
    }
  };
}
