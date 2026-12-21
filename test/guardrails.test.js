import assert from "node:assert/strict";
import { test } from "node:test";
import { InMemoryDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { createNight } from "../src/night.js";
import { tempDir, tempStore } from "./helpers.js";

const HEAD = "a".repeat(40);
const issue = (key, more = {}) => ({ key, severity: "MAJOR", message: `Problem ${key}`, component: "p:src/app.js", ...more });
const RISKY = [issue("I1", { severity: "BLOCKER" }), issue("I2", { component: "p:src/auth/login.js" })];
const HOTSPOT = { key: "H1", ruleKey: "r", message: "m", component: "p:src/app.js", vulnerabilityProbability: "HIGH" };

/** Runs nights on one store. Each call sets GUARDRAILS, whether Tirion's fixes change anything, and the gate. */
function setUp(t) {
  const dir = tempDir(t);
  const store = tempStore(t);
  const runStore = new InMemoryDurableRunStore();
  const calls = { tirion: 0, pushed: 0, merged: 0 };
  const state = { issues: RISKY, hotspots: [HOTSPOT] };
  let day = 0;
  const night = async (guardrails, { fixes = true, gate = "PASS", mergeable = "clean" } = {}) => {
    Object.assign(calls, { tirion: 0, pushed: 0, merged: 0 });
    const pull = { number: 1, state: "open", merged: false, mergeable_state: mergeable, head: { sha: HEAD } };
    day += 1;
    const ctx = {
      config: { ...loadConfig({ NIGHTSHIFT_HOME: dir, SONAR_TOKEN: "t", SONAR_PROJECT_KEY: "p", GUARDRAILS: guardrails, PROOF_TESTS: "FALSE" }), pollMs: 1 },
      store,
      runStore,
      sonar: {
        openIssues: async () => state.issues,
        openHotspots: async () => state.hotspots,
        rule: async () => undefined,
        pageFor: () => "url",
        pullRequestGate: async () => ({ result: gate }),
        gateFailureDetail: async () => "new_coverage: 10"
      },
      github: { findPullRequest: async () => pull, updatePullRequest: async () => {}, getPullRequest: async () => pull, mergePullRequest: async () => void (calls.merged += 1) },
      git: {
        startAttempt: async () => "b".repeat(40),
        addWorktree: async () => "dir",
        commitFix: async () => (fixes ? HEAD : undefined),
        finishedCommit: async () => undefined,
        push: async () => void (calls.pushed += 1),
        removeWorktree: async () => {}
      },
      tirion: async () => void (calls.tirion += 1),
      log: () => {}
    };
    const { errors } = await createNight(ctx, { now: () => new Date(Date.UTC(2026, 2, day, 12)) }).runNow();
    assert.deepEqual(errors, []);
    const runs = await runStore.list();
    const last = runs.at(-1).metadata.night;
    return runs.filter(({ metadata }) => metadata.night === last).map(({ agent }) => agent.id);
  };
  return { store, state, calls, night, statuses: () => store.list().map(({ status }) => status) };
}

const ALL = ["scanner", "fixer", "gatekeeper"];

test("with guardrails off, high-risk findings are fixed, pushed and merged by all three agents", async (t) => {
  const { store, calls, night, statuses } = setUp(t);
  assert.deepEqual(await night("FALSE"), ALL);
  assert.deepEqual(statuses(), ["done", "done", "done"]);
  assert.deepEqual(calls, { tirion: 3, pushed: 3, merged: 1 }, "three fixes in one pull request");
  assert.ok(store.list().every(({ risk }) => risk === "high"), "the risk is still recorded");
});

test("turning guardrails off releases what earlier nights held", async (t) => {
  const { calls, night, statuses } = setUp(t);
  await night("TRUE");
  assert.deepEqual(statuses(), ["needs_human", "needs_human", "needs_human"]);
  assert.deepEqual(await night("TRUE"), ["scanner"], "held findings stay held while guardrails are on");
  assert.deepEqual(await night("FALSE"), ALL);
  assert.deepEqual(statuses(), ["done", "done", "done"]);
  assert.equal(calls.merged, 1);
});

test("a failed fix is tried again only up to RETRY_LIMIT attempts", async (t) => {
  const { state, calls, night, statuses } = setUp(t);
  Object.assign(state, { issues: [issue("I1")], hotspots: [] });
  await night("TRUE", { fixes: false });
  assert.deepEqual(await night("TRUE"), ["scanner"]);
  await night("FALSE", { fixes: false });
  assert.equal(calls.tirion, 1);
  assert.deepEqual(await night("FALSE"), ["scanner"]);
  assert.deepEqual(statuses(), ["failed"]);
});

test("a high-risk fix whose gate already passed is merged without another Tirion run", async (t) => {
  const { store, state, calls, night, statuses } = setUp(t);
  Object.assign(state, { issues: [RISKY[0]], hotspots: [] });
  await night("TRUE");
  store.transition(store.list()[0], "retry", { note: "requeued by hand" });
  await night("TRUE");
  assert.deepEqual([statuses(), calls.merged], [["awaiting_approval"], 0]);
  assert.deepEqual(await night("FALSE"), ["scanner", "gatekeeper"]);
  assert.deepEqual([statuses(), calls.tirion, calls.merged], [["done"], 0, 1]);
});

for (const [name, outcome] of [["a failing gate", { gate: "FAIL" }], ["a merge conflict", { mergeable: "dirty" }]]) {
  test(`with guardrails off, ${name} still isn't merged and stays with a person`, async (t) => {
    const { state, calls, night, statuses } = setUp(t);
    Object.assign(state, { issues: [RISKY[0]], hotspots: [] });
    await night("FALSE", outcome);
    assert.deepEqual([statuses(), calls.merged], [["needs_human"], 0]);
    assert.deepEqual(await night("FALSE"), ["scanner"]);
  });
}

test("a held finding that Sonar no longer reports isn't released", async (t) => {
  const { state, night, statuses } = setUp(t);
  Object.assign(state, { issues: [RISKY[0]], hotspots: [] });
  await night("TRUE");
  state.issues = [];
  assert.deepEqual(await night("FALSE"), ["scanner"]);
  assert.deepEqual(statuses(), ["needs_human"]);
});

test("GUARDRAILS is TRUE unless it's set to FALSE, and nothing else is accepted", () => {
  assert.equal(loadConfig({}).guardrails, true);
  assert.equal(loadConfig({ GUARDRAILS: "true" }).guardrails, true);
  assert.equal(loadConfig({ GUARDRAILS: "False" }).guardrails, false);
  for (const value of ["no", "0", "FALS"]) assert.throws(() => loadConfig({ GUARDRAILS: value }), /GUARDRAILS must be/);
  assert.equal(loadConfig({}).tirion.access, "");
  assert.equal(loadConfig({ GUARDRAILS: "FALSE" }).tirion.access, "workspace");
  assert.equal(loadConfig({ GUARDRAILS: "FALSE", TIRION_ACCESS: "auto" }).tirion.access, "auto");
});
