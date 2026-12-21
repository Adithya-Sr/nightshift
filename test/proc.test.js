import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { run } from "../src/proc.js";

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("at the deadline a command that ignores SIGTERM is killed with its children, and the call returns", { timeout: 40_000 }, async () => {
  const script = `
    const { spawn } = require("node:child_process");
    process.on("SIGTERM", () => {});
    const child = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: "inherit" });
    console.log(process.pid, child.pid);
    setInterval(() => {}, 1000);
  `;
  const timeoutMs = 3000;
  const started = Date.now();
  const { timedOut, stdout } = await run(process.execPath, ["-e", script], { timeoutMs });
  assert.ok(Date.now() - started < timeoutMs + 15_000);
  assert.equal(timedOut, true);
  const pids = stdout.trim().split(" ").map(Number);
  assert.equal(pids.length, 2);
  for (let tries = 0; tries < 50 && pids.some(isAlive); tries += 1) await sleep(100);
  assert.deepEqual(pids.filter(isAlive), []);
});

test("a command that finishes in time isn't marked as timed out", async () => {
  const { code, timedOut, stdout } = await run(process.execPath, ["-e", "console.log('ok'); process.exitCode = 2"], { timeoutMs: 30_000 });
  assert.deepEqual([code, timedOut, stdout.trim()], [2, false, "ok"]);
});
