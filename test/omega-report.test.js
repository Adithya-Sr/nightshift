import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { InMemoryDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { createNight, describeNights } from "../src/night.js";
import { duration, reportFolder } from "../src/omega-report.js";
import { mortal, tempDir, tempStore } from "./helpers.js";

const HEAD = "a".repeat(40);
const FOLDER = "2026-03-01_12-00-00_UTC";
const issue = (key, more = {}) => ({ key, severity: "MAJOR", message: `Problem ${key}`, component: "p:src/app.js", line: 3, ...more });

/** A crew with everything outside Omega faked. `gates` lists the gate result of each poll, then PASS. */
function setUp(t, { gates = [] } = {}) {
  const dir = tempDir(t);
  const state = { issues: [issue("I1")], now: "2026-03-01T12:00:00Z" };
  const pull = { number: 7, state: "open", merged: false, mergeable_state: "clean", head: { sha: HEAD } };
  const ctx = {
    config: { ...loadConfig({ NIGHTSHIFT_HOME: dir, SONAR_TOKEN: "t", SONAR_PROJECT_KEY: "p" }), pollMs: 1 },
    store: tempStore(t),
    runStore: new InMemoryDurableRunStore(),
    sonar: {
      openIssues: async () => state.issues,
      openHotspots: async () => [],
      rule: async () => undefined,
      pageFor: () => "url",
      pullRequestGate: async () => ({ result: gates.shift() ?? "PASS" }),
      gateFailureDetail: async () => "new_coverage: 10"
    },
    github: { findPullRequest: async () => pull, updatePullRequest: async () => {}, getPullRequest: async () => pull, mergePullRequest: async () => {} },
    git: {
      startAttempt: async () => "b".repeat(40),
      addWorktree: async () => "dir",
      commitFix: async () => HEAD,
      finishedCommit: async () => undefined,
      push: async () => {},
      removeWorktree: async () => {}
    },
    tirion: async () => {},
    log: () => {}
  };
  const create = (more = {}) => createNight({ ...ctx, ...more }, { now: () => new Date(state.now) });
  const read = (...path) => readFileSync(join(dir, "omega-reports", ...path), "utf8");
  return { dir, ctx, state, create, read };
}

test("each night gets a dated folder with a report and Omega's logs", async (t) => {
  const { dir, ctx, state, create, read } = setUp(t, { gates: ["FAIL"] });
  await create().runNow();
  state.now = "2026-03-02T12:00:00Z";
  state.issues = [];
  await create().runNow();

  const second = "2026-03-02_12-00-00_UTC";
  assert.deepEqual(readdirSync(join(dir, "omega-reports")), [FOLDER, second]);
  assert.deepEqual(readdirSync(join(dir, "omega-reports", FOLDER)), ["omega-logs", "report.md"]);
  assert.deepEqual(readdirSync(join(dir, "omega-reports", FOLDER, "omega-logs")), ["runs.json", "timeline.log", "trace.json"]);

  const report = read(FOLDER, "report.md");
  assert.match(report, /· Finished/);
  assert.match(report, /It ran the Scanner, the Fixer and the Gatekeeper, with 4 hand-offs between agents, in /);
  assert.match(report, /The crew found 1 new problem and merged 1 fix\. No known problem is left open\./);
  assert.deepEqual([...report.matchAll(/^### (.*)$/gm)].map(([, title]) => title), ["1. Scanner", "2. Fixer", "3. Gatekeeper", "4. Fixer", "5. Gatekeeper"]);
  assert.match(report, /\| Pull sonar issues \| Done \| .* \| 1 open, of the types VULNERABILITY/);
  assert.match(report, /\| Scan ports \| Skipped \|/);
  assert.match(report, /\*\*Handed over to the Fixer:\*\* 1 finding to fix\./);
  assert.match(report, /scanner->>fixer: 1 finding to fix\n[\s\S]*gatekeeper-->>omega: night finished/);
  assert.match(report, /Nothing\. Enjoy your coffee\./);

  const runs = JSON.parse(read(FOLDER, "omega-logs", "runs.json"));
  assert.deepEqual(runs.map(({ agent }) => agent.id), ["scanner", "fixer", "gatekeeper", "fixer", "gatekeeper"]);
  const events = JSON.parse(read(FOLDER, "omega-logs", "trace.json"));
  const ids = new Set(runs.flatMap(({ id, runtimeRunId }) => [id, runtimeRunId]));
  assert.ok(events.every(({ runId }) => ids.has(runId)), "only this night's events");
  assert.equal(events.filter(({ kind }) => kind === "run.queued").length, 5, "including the one before the night was open");
  assert.match(read(FOLDER, "omega-logs", "timeline.log"), /^\S+Z scanner +tool\.finished +name="pull_sonar_issues" ok=true/m);
  assert.match(read(second, "report.md"), /It ran the Scanner, with 0 hand-offs/);
  assert.equal((await describeNights(ctx))[2], `Omega report: ${join(dir, "omega-reports", second, "report.md")}`);
});

test("the report lists what needs a person and links to the summary", async (t) => {
  const { dir, state, create, read } = setUp(t);
  state.issues = [issue("I1", { severity: "BLOCKER" })];
  await create().runNow();
  const report = read(FOLDER, "report.md");
  assert.match(report, /sent 1 to you\. 1 problem is open in total\./);
  assert.match(report, /## What needs you\n\n1\. Decide on 1 risky problem/);
  const link = /\[the night's summary\]\((.*?)\)/.exec(report)[1];
  assert.match(readFileSync(join(dir, "omega-reports", FOLDER, link), "utf8"), /# Summary of night-20260301T120000Z/);
});

test("a resumed night keeps one folder and reports Omega's recovery", async (t) => {
  const { dir, ctx, create, read } = setUp(t);
  const { store: runStore, kill } = mortal(ctx.runStore);
  let started = false;
  const tirion = async () => {
    started = true;
    await new Promise(() => {});
  };
  void create({ tirion, runStore }).runNow();
  while (!started) await new Promise((resolve) => setTimeout(resolve, 5));
  kill();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match(read(FOLDER, "report.md"), /In progress or interrupted/);

  await create().runNow();
  assert.deepEqual(readdirSync(join(dir, "omega-reports")), [FOLDER]);
  const report = read(FOLDER, "report.md");
  assert.match(report, /· Finished/);
  assert.match(report, /The crew was interrupted 1 time, and Omega picked the work up where it stopped\./);
  assert.match(report, /\| Crash recoveries \| 1 \|/);
});

test("an agent that fails is reported with its error and the steps it finished", async (t) => {
  const { ctx, create, read } = setUp(t);
  ctx.store.finishScan = () => {
    throw new Error("disk full");
  };
  const { errors } = await create().runNow();
  assert.equal(errors.length, 1);
  const report = read(FOLDER, "report.md");
  assert.match(report, /· Stopped: the Scanner failed/);
  assert.match(report, /> \*\*Error:\*\* .*disk full/);
  assert.match(report, /\| Pull sonar issues \| Done \|/);
});

test("a folder that can't be written doesn't stop the night, and says so once", async (t) => {
  const { dir, ctx, create } = setUp(t);
  writeFileSync(join(dir, "omega-reports"), "in the way");
  const lines = [];
  assert.deepEqual(await create({ log: (message) => lines.push(message) }).runNow(), { errors: [] });
  assert.equal(ctx.store.list()[0].status, "done");
  assert.equal(lines.filter((message) => message.startsWith("omega: couldn't write")).length, 1);
  assert.equal(lines.some((message) => message.startsWith("omega: report at")), false);
});

test("folder names sort by time, and durations read naturally", () => {
  assert.equal(reportFolder("night-20261219T203000Z"), "2026-12-19_20-30-00_UTC");
  assert.deepEqual([0, 999, 1000, 60_000, 61_000, 3_600_000, 3_661_000].map(duration), ["0 ms", "999 ms", "1 s", "1 min", "1 min 1 s", "1 h", "1 h 1 min"]);
});
