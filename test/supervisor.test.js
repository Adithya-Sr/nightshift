import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { loadConfig } from "../src/config.js";
import { interruptionText } from "../src/gaps.js";
import { renderOmegaReport } from "../src/omega-report.js";
import { createSupervisor, restartFromEnv } from "../src/supervisor.js";
import { runDemo } from "../scripts/demo-plug.js";
import { tempDir } from "./helpers.js";

const AT = "2026-03-01T21:25:00.000Z";

// A crew that notes each start, with the restart it was told about, and exits with the code for that start.
const CHILD = `
  const fs = require("node:fs");
  const [file, ...codes] = process.argv.slice(1);
  const starts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
  starts.push(process.env.NIGHTSHIFT_RESTART ?? null);
  fs.writeFileSync(file, JSON.stringify(starts));
  process.exit(Number(codes[starts.length - 1] ?? codes.at(-1)));
`;

function setUp(t, { codes, nights = ["night-1"], maxRestarts = 5, restartDelayMs = 10, script = CHILD }) {
  const file = join(tempDir(t), "starts.json");
  const lines = [];
  let exits = 0;
  const supervisor = createSupervisor({
    command: process.execPath,
    args: ["-e", script, file, ...codes.map(String)],
    restartDelayMs,
    maxRestarts,
    readNight: () => nights[Math.min(exits++, nights.length - 1)],
    log: (line) => lines.push(line),
    now: () => new Date(AT)
  });
  const starts = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []);
  return { supervisor, lines, starts, file };
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("a crew that crashes is started again and told that it's an automatic restart", async (t) => {
  const { supervisor, lines, starts } = setUp(t, { codes: [3, 0] });
  assert.deepEqual(await supervisor.run(), { status: "finished", restarts: 1 });
  const [first, second] = starts();
  assert.equal(first, null, "the first start is by a person");
  assert.deepEqual(JSON.parse(second), { code: 3, exitedAt: AT, count: 1 });
  assert.deepEqual(restartFromEnv({ NIGHTSHIFT_RESTART: second }), { code: 3, exitedAt: AT, count: 1 });
  assert.equal(restartFromEnv({}), undefined);
  assert.equal(restartFromEnv({ NIGHTSHIFT_RESTART: "{" }), undefined);
  assert.match(lines[0], /^supervisor: crew process exited with code 3 at 21:25, restarting it in 0\.01 s \(1 of 5 for night-1\)$/);
});

test("the restart limit holds for each night", async (t) => {
  const { supervisor, lines, starts } = setUp(t, { codes: [2], nights: ["night-a", "night-b", "night-b"], maxRestarts: 1 });
  assert.deepEqual(await supervisor.run(), { status: "gave_up", restarts: 2 });
  assert.equal(starts().length, 3);
  assert.match(lines.at(-1), /restarted 1 time\(s\) during night-b already, so it isn't restarted again/);
});

test("stop ends the crew and everything it started, and nothing is restarted", async (t) => {
  const script = `
    const fs = require("node:fs");
    const { spawn } = require("node:child_process");
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    fs.writeFileSync(process.argv[1], JSON.stringify([process.pid, child.pid]));
    setInterval(() => {}, 1000);
  `;
  const { supervisor, file } = setUp(t, { codes: [], script });
  const running = supervisor.run();
  while (!existsSync(file)) await sleep(20);
  const pids = JSON.parse(readFileSync(file, "utf8"));
  supervisor.stop();
  assert.deepEqual(await running, { status: "stopped", restarts: 0 });
  for (let tries = 0; tries < 50 && pids.some(isAlive); tries += 1) await sleep(100);
  assert.deepEqual(pids.filter(isAlive), []);
});

test("stop during the wait before a restart doesn't restart", async (t) => {
  const { supervisor, lines, starts } = setUp(t, { codes: [1], restartDelayMs: 60_000 });
  const running = supervisor.run();
  while (!lines.some((line) => line.includes("restarting it"))) await sleep(20);
  supervisor.stop();
  assert.deepEqual(await running, { status: "stopped", restarts: 0 });
  assert.equal(starts().length, 1);
});

test("the night report tells automatic restarts from a person starting the crew again", () => {
  const at = (time) => `2026-03-01T${time}:00.000Z`;
  const automatic = { from: at("21:25"), to: at("21:26"), restarted: true, automatic: { code: 1 }, repeated: ["a"], unsettled: 0 };
  const byHand = { from: at("22:00"), to: at("22:30"), restarted: true, repeated: [], unsettled: 0 };
  const text = "crew process exited with code 1 at 21:25, restarted automatically at 21:26, Omega resumed the night; 1 attempt(s) repeated";
  assert.equal(interruptionText(automatic), text);
  const run = { id: "r", agent: { id: "fixer", name: "Fixer", instructions: "x" }, status: "succeeded", createdAt: at("21:00"), startedAt: at("21:00"), endedAt: at("23:00"), checkpoints: [], metadata: { durableTaskScheduleCadence: "manual" } };
  const report = renderOmegaReport({
    night: "night-20260301T210000Z",
    runs: [run],
    events: [],
    running: false,
    at: at("23:00"),
    gaps: [automatic, byHand],
    outcome: { found: 0, merged: 0, failed: 0, sentToYou: 0, awaiting: 0, open: 0 },
    places: [],
    baseBranch: "main",
    sections: [],
    tasks: [],
    summaryPath: "x"
  });
  assert.ok(report.includes(`| Interruption 1 (automatic restart) | ${text} |`));
  assert.ok(report.includes("| Interruption 2 | interrupted at 22:00, Omega resumed at 22:30, 0 attempts repeated, nothing lost |"));
  assert.ok(report.includes(`- ${text}\n`));
  assert.match(report, /restarted the crew process automatically 1 time\./);
});

test("the restart settings are read and checked", () => {
  assert.deepEqual([loadConfig({}).restartDelayMs, loadConfig({}).maxRestarts], [5000, 20]);
  assert.deepEqual([loadConfig({ RESTART_DELAY_SECONDS: "0" }).restartDelayMs, loadConfig({ MAX_RESTARTS_PER_NIGHT: "0" }).maxRestarts], [0, 0]);
  assert.throws(() => loadConfig({ RESTART_DELAY_SECONDS: "-1" }), /RESTART_DELAY_SECONDS/);
  assert.throws(() => loadConfig({ MAX_RESTARTS_PER_NIGHT: "1.5" }), /MAX_RESTARTS_PER_NIGHT/);
});

test("a crew killed during a Tirion run is restarted, and Omega resumes the night without losing or repeating work", { timeout: 300_000 }, async () => {
  const { pass, failures, lines } = await runDemo({ log: () => {} });
  assert.deepEqual(failures, []);
  assert.equal(pass, true);
  assert.ok(lines.some((line) => / RESUMED night /.test(line)), lines.join("\n"));
});
