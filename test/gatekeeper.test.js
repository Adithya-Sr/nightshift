import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { createGatekeeper } from "../src/agents/gatekeeper.js";
import { runAlone } from "../src/omega.js";
import { SonarClient } from "../src/sonar.js";
import { requeueFindings } from "../src/requeue.js";
import { pendingFinding, submitted, tempStore } from "./helpers.js";

const HEAD = "a".repeat(40);
const runGatekeeper = (ctx) => runAlone(createGatekeeper(ctx));

function gatekeeperContext(t, { gate = { result: "WAITING", reason: "r" }, pull = {}, retryLimit = 2, risk = { severity: "CRITICAL", paths: [] } } = {}) {
  const store = tempStore(t);
  const { id } = pendingFinding(store, HEAD);
  const calls = [];
  const state = { number: 7, state: "open", merged: false, mergeable_state: "clean", head: { sha: HEAD }, ...pull };
  const github = {
    findPullRequest: async () => undefined,
    createPullRequest: async ({ branch }) => {
      calls.push(`create ${branch}`);
      return state;
    },
    updatePullRequest: async (number, { title }) => void calls.push(`update ${number} ${title}`),
    getPullRequest: async () => state,
    mergePullRequest: async (number, sha) => {
      calls.push(`merge ${number} ${sha}`);
      state.merged = true;
    }
  };
  const sonar = { pullRequestGate: async () => gate, gateFailureDetail: async () => "new_coverage: 10" };
  const ctx = { config: { baseBranch: "main", retryLimit, waitMs: 0, risk, guardrails: true }, store, sonar, github, log: () => {} };
  return { ctx, store, id, calls };
}

test("PASS opens the PR, merges the exact commit and finishes", async (t) => {
  const { ctx, store, id, calls } = gatekeeperContext(t, { gate: { result: "PASS" } });
  await runGatekeeper(ctx);
  assert.deepEqual(calls, [`create ${id}`, `merge 7 ${HEAD}`]);
  assert.equal(store.get(id).status, "done");
});

test("PASS doesn't merge a finding marked high risk, or one the current rule calls high risk", async (t) => {
  const marked = gatekeeperContext(t, { gate: { result: "PASS" } });
  marked.store.update(marked.id, { risk: "high" });
  const tightened = gatekeeperContext(t, { gate: { result: "PASS" }, risk: { severity: "MAJOR", paths: [] } });
  for (const { ctx, store, id, calls } of [marked, tightened]) {
    await runGatekeeper(ctx);
    assert.deepEqual(calls, [`create ${id}`]);
    assert.deepEqual([store.get(id).status, store.get(id).risk], ["awaiting_approval", "high"]);
    assert.match(store.transitions(id).at(-1).note, /gate passed, but this is high risk/);
  }
});

test("anything but PASS never merges", async (t) => {
  const { ctx, store, id, calls } = gatekeeperContext(t);
  await runGatekeeper(ctx);
  await runGatekeeper(ctx);
  assert.deepEqual(calls, [`create ${id}`]);
  assert.equal(store.get(id).status, "pending_gate");
  assert.equal(store.getPoll(store.get(id)).last_result, "WAITING");
});

test("FAIL goes back for a retry with its context, then to a human at the limit", async (t) => {
  const { ctx, store, id, calls } = gatekeeperContext(t, { gate: { result: "FAIL" } });
  await runGatekeeper(ctx);
  const retry = store.get(id);
  const { failed_gates: failed, failure_context: context } = store.fixBranch(id);
  assert.deepEqual([retry.status, failed, context], ["retry", 1, "new_coverage: 10"]);
  submitted(store, id, id, HEAD);
  await runGatekeeper(ctx);
  assert.equal(store.get(id).status, "needs_human");
  assert.equal(store.fixBranch(id).failed_gates, 2);
  assert.deepEqual(calls, [`create ${id}`]);
});

test("fixes that share a branch share one PR and one gate", async (t) => {
  const { ctx, store, id, calls } = gatekeeperContext(t, { gate: { result: "FAIL" } });
  const other = store.addFinding({ type: "cve", identity: { issue: "B" }, detail: { message: "m", severity: "MAJOR", component: "p:b.js" } }).id;
  submitted(store, other, id, HEAD);
  ctx.sonar.gateFailureDetail = async () => "js:S1 at p:b.js:3: wrong";
  const statuses = () => [store.get(id).status, store.get(other).status];
  await runGatekeeper(ctx);
  assert.deepEqual(statuses(), ["pending_gate", "retry"], "the one in the file the gate names corrects it");
  await runGatekeeper(ctx);
  assert.equal(store.fixBranch(id).failed_gates, 1, "not judged again while it's being corrected");

  submitted(store, other, id, HEAD);
  await runGatekeeper(ctx);
  assert.deepEqual(statuses(), ["needs_human", "needs_human"]);
  assert.deepEqual(calls, [`create ${id}`]);

  assert.deepEqual(requeueFindings(store, [id]).sort(), [id, other].sort());
  assert.deepEqual(statuses(), ["retry", "pending_gate"]);
  submitted(store, id, id, HEAD);
  ctx.sonar.pullRequestGate = async () => ({ result: "PASS" });
  await runGatekeeper(ctx);
  assert.deepEqual(statuses(), ["done", "done"]);
  assert.equal(calls.filter((call) => call.startsWith("merge")).length, 1);
});

test("a fix that joins an open PR is added to its description", async (t) => {
  const { ctx, store, id, calls } = gatekeeperContext(t);
  await runGatekeeper(ctx);
  const other = store.addFinding({ type: "cve", identity: { issue: "B" }, detail: { message: "m", severity: "MAJOR" } }).id;
  submitted(store, other, id, HEAD);
  await runGatekeeper(ctx);
  assert.deepEqual(calls, [`create ${id}`, "update 7 Fix 2 problems in main"]);
  assert.equal(store.get(other).pr_number, 7);
});

test("a merge that finished before a crash isn't repeated", async (t) => {
  const { ctx, store, id, calls } = gatekeeperContext(t, { gate: { result: "PASS" }, pull: { merged: true, state: "closed" } });
  store.savePoll(store.get(id), "PASS");
  await runGatekeeper(ctx);
  assert.equal(calls.some((call) => call.startsWith("merge")), false);
  assert.equal(store.get(id).status, "done");
  assert.match(store.transitions(id).at(-1).note, /after the gate passed/);
});

for (const [name, pull] of [
  ["someone else's commit", { head: { sha: "c".repeat(40) } }],
  ["a closed PR", { state: "closed" }],
  ["merge conflicts", { mergeable_state: "dirty" }]
]) {
  test(`${name} goes to a human without a merge`, async (t) => {
    const { ctx, store, id, calls } = gatekeeperContext(t, { gate: { result: "PASS" }, pull });
    await runGatekeeper(ctx);
    assert.equal(store.get(id).status, "needs_human");
    assert.deepEqual(calls, [`create ${id}`]);
  });
}

test("a PR still showing the previous commit is waited for", async (t) => {
  const { ctx, store, id } = gatekeeperContext(t, { gate: { result: "PASS" }, pull: { head: { sha: "b".repeat(40) } } });
  await runGatekeeper(ctx);
  assert.equal(store.get(id).status, "pending_gate");
});

test("an API error leaves the finding pending and is reported", async (t) => {
  const { ctx, store, id } = gatekeeperContext(t);
  ctx.github.getPullRequest = async () => {
    throw new Error("offline");
  };
  assert.deepEqual((await runGatekeeper(ctx)).errors, [`${id}: offline`]);
  assert.equal(store.get(id).status, "pending_gate");
});

test("Sonar's gate counts only for the commit that was pushed", async (t) => {
  let entry;
  const server = createServer((request, response) => response.end(JSON.stringify({ pullRequests: entry ? [entry] : [] })));
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  const client = new SonarClient({ url: `http://127.0.0.1:${server.address().port}`, token: "t", projectKey: "p" });
  const result = async (sha, qualityGateStatus) => {
    entry = { key: "7", commit: sha && { sha }, status: { qualityGateStatus } };
    return (await client.pullRequestGate(7, HEAD)).result;
  };
  assert.equal(await result(HEAD, "OK"), "PASS");
  assert.equal(await result(HEAD, "ERROR"), "FAIL");
  assert.equal(await result(HEAD, "NONE"), "WAITING");
  assert.equal(await result(HEAD, undefined), "WAITING");
  assert.equal(await result("c".repeat(40), "OK"), "WAITING");
  assert.equal(await result(undefined, "OK"), "WAITING");
  entry = undefined;
  assert.equal((await client.pullRequestGate(7, HEAD)).result, "WAITING");
});
