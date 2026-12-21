import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { InMemoryDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { rebuildLifecycleLogs } from "../src/log.js";
import { createNight, describeNights } from "../src/night.js";
import { writeMainReport } from "../src/main-report.js";
import { wasEditRefused } from "../src/tirion.js";
import { mortal, pendingFinding, tempDir, tempStore } from "./helpers.js";

const HEAD = "a".repeat(40);
const issue = (key, more = {}) => ({ key, severity: "MAJOR", message: `Problem ${key}`, component: "p:src/app.js", line: 3, ...more });

/** A crew whose Tirion changes nothing unless `fixes` is true, with every gate passing. */
function setUp(t) {
  const dir = tempDir(t);
  const state = { issues: [], fixes: false, outcome: undefined, now: "2026-03-01T12:00:00Z" };
  const pull = { number: 7, state: "open", merged: false, mergeable_state: "clean", head: { sha: HEAD } };
  const ctx = {
    config: { ...loadConfig({ NIGHTSHIFT_HOME: dir, SONAR_TOKEN: "t", SONAR_PROJECT_KEY: "p", PROOF_TESTS: "FALSE" }), pollMs: 1 },
    store: tempStore(t),
    runStore: new InMemoryDurableRunStore(),
    sonar: {
      openIssues: async () => state.issues,
      openHotspots: async () => [],
      rule: async () => undefined,
      pageFor: () => "url",
      pullRequestGate: async () => ({ result: "PASS" })
    },
    github: { findPullRequest: async () => pull, updatePullRequest: async () => {}, getPullRequest: async () => pull, mergePullRequest: async () => {} },
    git: {
      startAttempt: async () => "b".repeat(40),
      addWorktree: async () => "dir",
      commitFix: async () => (state.fixes ? HEAD : undefined),
      finishedCommit: async () => undefined,
      push: async () => {},
      removeWorktree: async () => {}
    },
    tirion: async () => state.outcome,
    log: () => {}
  };
  const night = () => createNight(ctx, { now: () => new Date(state.now) }).runNow();
  const read = (...path) => readFileSync(join(dir, "runs", ...path), "utf8");
  return { dir, ctx, state, night, read };
}

test("each night gets its own folder with a summary and only its own logs", async (t) => {
  const { dir, ctx, state, night, read } = setUp(t);
  state.issues = [issue("I1")];
  state.fixes = true;
  await night();
  state.issues = [issue("I2", { severity: "BLOCKER" })];
  state.now = "2026-03-02T12:00:00Z";
  await night();

  const [first, second] = ["night-20260301T120000Z", "night-20260302T120000Z"];
  assert.deepEqual(readdirSync(join(dir, "runs")), [first, second]);
  const [one, two] = ctx.store.list().map(({ id }) => id);
  assert.deepEqual(readdirSync(join(dir, "runs", first, "findings")), [`${one}.log`]);
  assert.deepEqual(readdirSync(join(dir, "runs", second, "findings")), [`${two}.log`]);
  assert.match(read(first, "run.log"), new RegExp(`^\\S+Z scanner: new finding ${one}$`, "m"));
  assert.doesNotMatch(read(second, "run.log"), new RegExp(one));

  assert.match(read(first, "summary.md"), /\*\*Status:\*\* Finished/);
  assert.match(read(first, "summary.md"), /scanner succeeded → fixer succeeded → gatekeeper succeeded/);
  assert.match(read(first, "summary.md"), /\| Fixed and merged \| 1 \|/);
  assert.match(read(first, "summary.md"), /new → in_progress → pending_gate → done/);
  assert.match(read(first, "summary.md"), /Nothing\. No problem needs you\./);
  assert.match(read(second, "summary.md"), /\| Fixed and merged \| 0 \|/);
  assert.match(read(second, "summary.md"), /### 1\. Decide on 1 risky problem\n[\s\S]*- \[ \] Problem I2, `src\/app\.js:3` \(`cve-\w+`\): severity BLOCKER/);
  assert.equal((await describeNights(ctx))[1], `Summary: ${join(dir, "runs", second, "summary.md")}`);
});

test("fixes that failed for one cause are one task, with the command that retries them all", async (t) => {
  const { ctx, state, night, read } = setUp(t);
  state.issues = [issue("I1"), issue("I2")];
  state.outcome = { answer: "My edit was denied.", editsBlocked: true };
  await night();
  const text = read("night-20260301T120000Z", "summary.md");
  const ids = ctx.store.list().map(({ id }) => id);
  assert.match(text, /### 1\. Let Tirion edit files, then retry 2 fixes\n\nTirion wasn't allowed[\s\S]*TIRION_ACCESS=workspace/);
  const command = /npm run requeue -- (.*)/.exec(text)[1].split(" ");
  assert.deepEqual(command.sort(), ids.sort());
  const { note, output } = ctx.store.transitions(ids[0]).at(-1);
  assert.deepEqual([note, output], ["Tirion wasn't allowed to edit files", "My edit was denied."]);
  assert.doesNotMatch(text, /### 2\./);
});

test("other failures keep their own reason, and errors come first", async (t) => {
  const { dir, ctx, state, night, read } = setUp(t);
  state.issues = [issue("I1")];
  state.outcome = { answer: "The code is already safe.\n\nLong story.", editsBlocked: false, output: "tool: RAW" };
  ctx.sonar.openHotspots = async () => {
    throw new Error("403");
  };
  await night();
  const text = read("night-20260301T120000Z", "summary.md");
  assert.match(text, /### 1\. Fix 1 error that stopped part of the work\n\n- \[ \] pull_sonar_hotspots: 403/);
  assert.match(text, /### 2\. Look at 1 failed fix\n[\s\S]*: no change made: The code is already safe\.\n/);

  writeMainReport(ctx);
  const main = readFileSync(join(dir, "reports", "main.md"), "utf8");
  assert.match(main, /\*\*Status:\*\* The fix failed: no change made: The code is already safe\.\n/);
  const omega = readFileSync(join(dir, "omega-reports", "2026-03-01_12-00-00_UTC", "report.md"), "utf8");
  assert.match(omega, /## Failed fixes\n[\s\S]*\| Problem I1 \| `src\/app\.js:3` \| no change made: The code is already safe\. \|/);
  for (const report of [text, main, omega]) assert.doesNotMatch(report, /RAW|Long story/);
});

test("an interrupted night says so, then continues in the same folder", async (t) => {
  const { dir, ctx, state, read } = setUp(t);
  state.issues = [issue("I1")];
  state.fixes = true;
  let started = false;
  const tirion = async () => {
    started = true;
    await new Promise(() => {});
  };
  const at = { now: () => new Date(state.now) };
  const { store: runStore, kill } = mortal(ctx.runStore);
  void createNight({ ...ctx, tirion, runStore }, at).runNow();
  while (!started) await new Promise((resolve) => setTimeout(resolve, 5));
  kill();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.match(read("night-20260301T120000Z", "summary.md"), /Not finished[\s\S]*`npm run night` continues it/);

  state.now = "2026-03-01T15:00:00Z";
  await createNight(ctx, at).runNow();
  assert.deepEqual(readdirSync(join(dir, "runs")), ["night-20260301T120000Z"]);
  const text = read("night-20260301T120000Z", "summary.md");
  assert.match(text, /\*\*Status:\*\* Finished/);
  assert.match(text, /\| Newly found \| 1 \|/, "what happened before the interruption still counts");
});

test("a night killed between its last agent and its summary is completed on the next start", async (t) => {
  const { ctx, state, night, read } = setUp(t);
  await assert.rejects(
    createNight({ ...ctx, updateReport: () => { throw new Error("killed"); } }, { now: () => new Date(state.now) }).runNow(),
    /killed/
  );
  assert.match(read("night-20260301T120000Z", "summary.md"), /Not finished/);
  state.now = "2026-03-02T12:00:00Z";
  await night();
  for (const name of ["night-20260301T120000Z", "night-20260302T120000Z"]) assert.match(read(name, "summary.md"), /\*\*Status:\*\* Finished/);
});

test("a run folder that can't be written doesn't stop the night", async (t) => {
  const { dir, ctx, state, night } = setUp(t);
  writeFileSync(join(dir, "runs"), "in the way");
  state.issues = [issue("I1")];
  state.fixes = true;
  assert.deepEqual(await night(), { errors: [] });
  assert.equal(ctx.store.list()[0].status, "done");
});

test("logs from the old flat layout move to runs/history", (t) => {
  const dir = tempDir(t);
  const store = tempStore(t);
  const { id } = pendingFinding(store);
  writeFileSync(join(dir, `${id}.log`), "old");
  rebuildLifecycleLogs(dir, store);
  assert.equal(existsSync(join(dir, `${id}.log`)), false);
  assert.equal(readFileSync(join(dir, "history", `${id}.log`), "utf8").trim().split("\n").length, 3);
});

test("a refused edit is recognised in Tirion's output", () => {
  const refused = "tool: read_slice, names.js\ntool: apply_patch, names.js, denied: This permission needs a person to choose.; capability=edit target=path:names.js\n";
  assert.equal(wasEditRefused(refused), true);
  assert.equal(wasEditRefused("tool: shell, npm i, denied: no network; capability=network target=x\n"), false);
});
