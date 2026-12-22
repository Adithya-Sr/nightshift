import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

const MAX_OUTPUT = 4_000_000;
const DRAIN_MS = 2000;
const KILL_WAIT_MS = 10_000;
const TASKKILL_MS = 5000;
const live = new Set();

/** Child processes never see the crew's API tokens. NODE_TEST_CONTEXT would change how `node --test` reports. */
export function childEnv(extra = {}) {
  const { SONAR_TOKEN, GITHUB_TOKEN, NODE_TEST_CONTEXT, ...env } = process.env;
  return { ...env, ...extra };
}

/** Ends a command and everything it started. On Windows with taskkill /T /F, elsewhere through its process group. */
export function killTree(child) {
  if (process.platform === "win32") {
    // By its full path, so that a taskkill.exe earlier in PATH can't run instead.
    const taskkill = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
    const { status } = spawnSync(taskkill, ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: TASKKILL_MS });
    // At least end the command itself if taskkill couldn't.
    if (status !== 0) child.kill("SIGKILL");
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // The process group has already exited.
  }
}

export function killLiveChildren() {
  for (const child of live) killTree(child);
}

/**
 * Runs a command to completion. A nonzero exit is returned; only a command that can't start rejects. After `timeoutMs`
 * its whole process tree is killed, and the call returns at most 10 seconds later even if something survives that.
 */
export function run(command, args, { cwd, env, timeoutMs, shell = false } = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: childEnv(env),
      shell,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32"
    });
    live.add(child);
    const output = { stdout: "", stderr: "" };
    for (const stream of ["stdout", "stderr"]) {
      child[stream].setEncoding("utf8");
      child[stream].on("data", (chunk) => {
        output[stream] = (output[stream] + chunk).slice(-MAX_OUTPUT);
      });
    }
    let timedOut = false;
    let timer;
    let drainTimer;
    let giveUpTimer;
    const settle = () => {
      clearTimeout(timer);
      clearTimeout(drainTimer);
      clearTimeout(giveUpTimer);
      live.delete(child);
    };
    const closeStreams = () => {
      child.stdout.destroy();
      child.stderr.destroy();
    };
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        timedOut = true;
        giveUpTimer = setTimeout(() => {
          settle();
          closeStreams();
          child.unref();
          resolveRun({ code: null, timedOut, ...output });
        }, KILL_WAIT_MS);
        killTree(child);
      }, timeoutMs);
    }
    child.once("error", (error) => {
      settle();
      reject(new Error(`Can't start ${command}: ${error.message}`));
    });
    // "close" waits for every holder of the output pipes, and a command can leave a background process
    // holding them. Once the command itself has exited, give its last output a moment and move on.
    child.once("exit", () => {
      clearTimeout(timer);
      drainTimer = setTimeout(closeStreams, DRAIN_MS);
    });
    child.once("close", (code) => {
      settle();
      resolveRun({ code, timedOut, ...output });
    });
  });
}

/** The end of a command's output, for error messages and failure context. */
export function tail({ stdout, stderr }, length = 1500) {
  return (stderr.trim() || stdout.trim()).slice(-length);
}
