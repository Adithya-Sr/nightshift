import assert from "node:assert/strict";
import { test } from "node:test";
import { InMemoryDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { NightController, createNight, describeNights } from "../src/night.js";
import { crewAgent, runAlone } from "../src/omega.js";
import { mortal, tempDir, tempStore } from "./helpers.js";

const HEAD = "a".repeat(40);
const ignore = () => {};
const issue = (key, more = {}) => ({ key, severity: "MAJOR", component: "p:src/app.js", ...more });

/** The whole crew with git, Tirion, Sonar and GitHub faked. `gates` lists the gate result of each poll. */
function crew(t, { issues = [], hotspots = [], gates = [], now, tirion = async () => {} } = {}) {
  let time = now;
  const pull = { number: 1, state: "open", merged: false, mergeable_state: "clean", head: { sha: HEAD } };
  const ctx = {
    config: { ...loadConfig({ NIGHTSHIFT_HOME: tempDir(t), SONAR_TOKEN: "t", SONAR_PROJECT_KEY: "p" }), pollMs: 1 },
    store: tempStore(t),
    runStore: new InMemoryDurableRunStore(),
    sonar: {
      openIssues: async () => issues,
      openHotspots: async () => hotspots,
      rule: async () => undefined,
      pageFor: () => "url",
      pullRequestGate: async () => ({ result: gates.shift() ?? "WAITING", reason: "r" }),
      gateFailureDetail: async () => "new_coverage: 10"
    },
    github: { findPullRequest: async () => pull, updatePullRequest: async () => {}, getPullRequest: async () => pull, mergePullRequest: async () => ignore() },
    git: {
      startAttempt: async () => "b".repeat(40),
      addWorktree: async () => "dir",
      commitFix: async () => HEAD,
      finishedCommit: async () => undefined,
      push: async () => {},
      removeWorktree: async () => {}
    },
    tirion,
    log: ignore
  };
  const night = createNight(ctx, time === undefined ? {} : { now: () => new Date(time) });
  return { ctx, night, setTime: (value) => (time = value), runs: () => ctx.runStore.list() };
}

const chain = (runs) => runs.map(({ agent }) => agent.id);

test("a night passes from agent to agent as Omega hand-offs, including a retry", async (t) => {
  const { ctx, night, runs } = crew(t, { issues: [issue("I1")], gates: ["WAITING", "ERROR", "FAIL", "PASS"] });
  assert.deepEqual(await night.runNow(), { errors: [] });
  const all = await runs();
  assert.deepEqual(chain(all), ["scanner", "fixer", "gatekeeper", "fixer", "gatekeeper"]);
  for (const [index, run] of all.entries()) {
    assert.equal(run.status, "succeeded");
    assert.equal(run.output.handoff?.toAgentId, all[index + 1]?.agent.id);
    assert.equal(run.metadata.handoffFromRunId, all[index - 1]?.id);
    assert.equal(run.metadata.night, all[0].metadata.durableTaskEpochId);
  }
  assert.equal(ctx.store.list()[0].status, "done");
  assert.match((await describeNights(ctx))[0], /^night-\S+: scanner succeeded -> fixer succeeded -> .* -> gatekeeper succeeded$/);
});

test("a night with nothing to do ends after the Scanner", async (t) => {
  const { night, runs } = crew(t);
  await night.runNow();
  assert.deepEqual(chain(await runs()), ["scanner"]);
});

test("high-risk findings go to a human without a fix, while low-risk ones carry on", async (t) => {
  let fixes = 0;
  const issues = [issue("I1", { severity: "BLOCKER" }), issue("I2", { component: "p:src/auth/login.js" }), issue("I3")];
  const { ctx, night } = crew(t, { issues, gates: ["PASS"], tirion: async () => void (fixes += 1) });
  await night.runNow();
  const result = Object.fromEntries(ctx.store.list().map(({ detail, status, risk, attempt }) => [detail.issue, [status, risk, attempt]]));
  assert.deepEqual(result, { I1: ["needs_human", "high", 0], I2: ["needs_human", "high", 0], I3: ["done", "low", 1] });
  assert.equal(fixes, 1);
  const blocked = ctx.store.list("needs_human").find(({ detail }) => detail.issue === "I1");
  assert.match(ctx.store.transitions(blocked.id).at(-1).note, /^triage: high risk, severity BLOCKER/);
});

test("a security hotspot goes to a human, and the report is updated after every agent", async (t) => {
  const { ctx } = crew(t, { hotspots: [{ key: "H1", ruleKey: "r", message: "m", component: "p:src/app.js", vulnerabilityProbability: "LOW" }] });
  let updates = 0;
  await createNight({ ...ctx, updateReport: () => (updates += 1) }).runNow();
  assert.deepEqual(ctx.store.list().map(({ type, status, attempt }) => [type, status, attempt]), [["hotspot", "needs_human", 0]]);
  assert.equal(updates, 2);
});

test("a high-risk finding requeued by a person is fixed, but never merged by the crew", async (t) => {
  let fixes = 0;
  let merges = 0;
  const { ctx, night, setTime } = crew(t, {
    issues: [issue("I1", { severity: "BLOCKER" })],
    gates: ["PASS"],
    tirion: async () => void (fixes += 1),
    now: "2026-03-01T12:00:00Z"
  });
  ctx.github.mergePullRequest = async () => void (merges += 1);
  await night.runNow();
  ctx.store.transition(ctx.store.list()[0], "retry", { note: "requeued by hand" });
  setTime("2026-03-01T13:00:00Z"); // Omega names a night by the second, so the two need different times.
  await night.runNow();
  const [finding] = ctx.store.list();
  assert.deepEqual([finding.status, finding.risk, finding.pr_number, fixes, merges], ["awaiting_approval", "high", 1, 1, 0]);
});

test("Omega queues each night once, when it falls due", async (t) => {
  const { night, runs, setTime } = crew(t, { now: "2026-03-01T12:00:00Z" });
  assert.equal((await night.queueDueNight()).queued, 0, "the first start waits for the next 02:00");
  setTime("2026-03-02T01:59:59Z");
  assert.equal((await night.queueDueNight()).queued, 0);
  setTime("2026-03-02T02:00:01Z");
  assert.equal((await night.queueDueNight()).queued, 1);
  assert.equal((await night.queueDueNight()).alreadyQueued, 1);
  await night.controller.dispatchNext();
  setTime("2026-03-02T23:00:00Z");
  assert.equal((await night.queueDueNight()).due, 0, "a finished night isn't due again");
  setTime("2026-03-03T02:00:00Z");
  assert.equal((await night.queueDueNight()).queued, 1);
  assert.deepEqual((await runs()).map(({ metadata }) => metadata.night), ["night-20260302T020000Z", "night-20260303T020000Z"]);
});

test("after several missed nights only the latest is run", async (t) => {
  const { night, runs, setTime } = crew(t, { now: "2026-03-01T12:00:00Z" });
  await night.queueDueNight();
  setTime("2026-03-09T09:00:00Z");
  assert.equal((await night.queueDueNight()).queued, 1);
  await night.controller.dispatchNext();
  assert.equal((await night.queueDueNight()).due, 0);
  assert.deepEqual((await runs()).map(({ metadata }) => metadata.night), ["night-20260309T020000Z"]);
});

test("a hand-off lost between two runs is queued on restart, once", async (t) => {
  const { ctx, night, runs } = crew(t, { issues: [issue("I1")], gates: ["PASS"] });
  const submitIfAbsent = night.controller.submitIfAbsent.bind(night.controller);
  let calls = 0;
  night.controller.submitIfAbsent = (...args) => {
    calls += 1;
    if (calls === 2) throw new Error("killed");
    return submitIfAbsent(...args);
  };
  await assert.rejects(night.runNow(), /killed/);
  assert.deepEqual(chain(await runs()), ["scanner"]);

  const restarted = createNight(ctx);
  await restarted.controller.recoverHandoffs();
  await restarted.controller.recoverHandoffs();
  assert.deepEqual(chain(await runs()), ["scanner", "fixer"]);
  await restarted.runNow();
  assert.deepEqual(chain(await runs()), ["scanner", "fixer", "gatekeeper"]);
  assert.equal(ctx.store.list()[0].status, "done");
});

test("a Fixer killed mid-fix settles that finding before any new one, in the same run", async (t) => {
  const prompts = [];
  const tirion = async (prompt) => {
    prompts.push(prompt);
    if (prompts.length === 1) await new Promise(ignore);
  };
  const { ctx, runs } = crew(t, { issues: [issue("I1"), issue("I2")], gates: ["PASS", "PASS"], tirion });
  const { store: runStore, kill } = mortal(ctx.runStore);
  void createNight({ ...ctx, runStore }).runNow();
  while (prompts.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  kill();
  await new Promise((resolve) => setTimeout(resolve, 5));

  await createNight(ctx).runNow();
  assert.equal(prompts.length, 3);
  assert.equal(prompts[1], prompts[0]);
  assert.notEqual(prompts[2], prompts[0]);
  assert.deepEqual(chain(await runs()), ["scanner", "fixer", "gatekeeper"]);
  assert.deepEqual(ctx.store.list().map(({ status, attempt }) => [status, attempt]), [["done", 1], ["done", 1]]);
});

test("an interrupted run repeats only the step that was cut off", async () => {
  const calls = [];
  let hang = true;
  const step = (id) => ({
    id,
    description: id,
    run: async () => {
      calls.push(id);
      if (id === "second" && hang) await new Promise(ignore);
      return {};
    }
  });
  const item = crewAgent({ id: "a", name: "A", instructions: "x", handoffs: [], steps: [step("first"), step("second")] });
  const store = new InMemoryDurableRunStore();
  const controller = () => new NightController({ agents: [item], store, log: ignore });
  const killed = controller();
  await killed.submit(item.spec, { input: "go" });
  void killed.dispatchNext();
  while (!calls.includes("second")) await new Promise((resolve) => setTimeout(resolve, 5));
  hang = false;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const run = await controller().dispatchNext({ recoverStaleAfterMs: 1 });
  assert.equal(run.status, "succeeded");
  assert.deepEqual(calls, ["first", "second", "second"]);
});

test("Omega refuses a hand-off to an agent that isn't declared", async () => {
  const run = async () => ({ handoff: { agent: "gatekeeper", reason: "skip the Fixer" } });
  const item = crewAgent({ id: "a", name: "A", instructions: "x", handoffs: ["fixer"], steps: [{ id: "only", description: "x", run }] });
  await assert.rejects(runAlone(item), /omega_handoff failed: .*allowlist/);
});

test("a step that throws fails the run with its reason", async () => {
  const run = async () => {
    throw new Error("disk full");
  };
  const item = crewAgent({ id: "a", name: "A", instructions: "x", handoffs: [], steps: [{ id: "only", description: "x", run }] });
  await assert.rejects(runAlone(item), /only failed: disk full/);
});

test("NIGHTLY_AT must be a time of day", () => {
  assert.equal(loadConfig({ NIGHTLY_AT: "23:30" }).nightlyAt, "23:30");
  for (const value of ["24:00", "2am", "2:00"]) assert.throws(() => loadConfig({ NIGHTLY_AT: value }), /NIGHTLY_AT/);
});
