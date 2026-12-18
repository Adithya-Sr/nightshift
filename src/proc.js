import { spawn, spawnSync } from "node:child_process";

const MAX_OUTPUT = 4_000_000;
const DRAIN_MS = 2000;
const live = new Set();

/** Child processes never see the crew's API tokens. NODE_TEST_CONTEXT would change how `node --test` reports. */
export function childEnv(extra = {}) {
  const { SONAR_TOKEN, GITHUB_TOKEN, NODE_TEST_CONTEXT, ...env } = process.env;
  return { ...env, ...extra };
}

function killTree(child) {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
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

/** Runs a command to completion. A nonzero exit is returned; only a command that can't start rejects. */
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
    const timer =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            killTree(child);
          }, timeoutMs);
    let drainTimer;
    const settle = () => {
      clearTimeout(timer);
      clearTimeout(drainTimer);
      live.delete(child);
    };
    child.once("error", (error) => {
      settle();
      reject(new Error(`Can't start ${command}: ${error.message}`));
    });
    // "close" waits for every holder of the output pipes, and a command can leave a background process
    // holding them. Once the command itself has exited, give its last output a moment and move on.
    child.once("exit", () => {
      clearTimeout(timer);
      drainTimer = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, DRAIN_MS);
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
