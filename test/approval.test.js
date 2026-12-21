import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createGatekeeper } from "../src/agents/gatekeeper.js";
import { approveFix, rejectFix } from "../src/approval.js";
import { runAlone } from "../src/omega.js";
import { requeueFindings } from "../src/requeue.js";
import { FindingsStore } from "../src/store.js";
import { pendingFinding, tempDir, tempStore } from "./helpers.js";

const HEAD = "a".repeat(40);

/** A high-risk fix whose gate passed, so that it waits for approval in PR #7. */
async function setUp(t) {
  const store = tempStore(t);
  const { id } = pendingFinding(store, HEAD);
  store.update(id, { risk: "high" });
  const merges = [];
  const pull = { number: 7, state: "open", merged: false, mergeable_state: "clean", head: { sha: HEAD } };
  const gate = { result: "PASS" };
  const ctx = {
    config: { baseBranch: "main", retryLimit: 2, waitMs: 0, risk: { severity: "CRITICAL", paths: [] }, guardrails: true },
    store,
    sonar: { pullRequestGate: async () => gate, gateFailureDetail: async () => "new_coverage: 10" },
    github: {
      findPullRequest: async () => pull,
      updatePullRequest: async () => {},
      getPullRequest: async () => ({ ...pull }),
      mergePullRequest: async (number, sha) => {
        merges.push(`${number} ${sha}`);
        Object.assign(pull, { merged: true, state: "closed" });
      }
    },
    log: () => {}
  };
  const poll = () => runAlone(createGatekeeper(ctx));
  await poll();
  assert.equal(store.get(id).status, "awaiting_approval");
  assert.deepEqual(merges, []);
  return { ctx, store, id, merges, pull, gate, poll, note: () => store.transitions(id).at(-1).note };
}

test("approve merges exactly the commit that passed", async (t) => {
  const { ctx, store, id, merges, note } = await setUp(t);
  assert.match(await approveFix(ctx, id), /PR #7 is merged, with 1 fix/);
  assert.deepEqual(merges, [`7 ${HEAD}`]);
  assert.deepEqual([store.get(id).status, note()], ["done", "approved by a person, PR #7 merged"]);
  await assert.rejects(approveFix(ctx, id), /is done\. Only findings in awaiting_approval/);
});

for (const [name, change, reason] of [
  ["someone else's commit", ({ pull }) => (pull.head = { sha: "c".repeat(40) }), /commits the crew didn't push/],
  ["a gate that no longer passes", ({ gate }) => (gate.result = "FAIL"), /quality gate of PR #7 doesn't pass/],
  ["a closed PR", ({ pull }) => (pull.state = "closed"), /closed without being merged/],
  ["a merge conflict", ({ pull }) => (pull.mergeable_state = "dirty"), /merge conflicts/]
]) {
  test(`approve refuses ${name}`, async (t) => {
    const context = await setUp(t);
    change(context);
    await assert.rejects(approveFix(context.ctx, context.id), reason);
    assert.deepEqual([context.store.get(context.id).status, context.merges], ["awaiting_approval", []]);
  });
}

test("a PR that a reviewer merged on GitHub is done, also with their own commits", async (t) => {
  const { store, id, merges, pull, poll, note } = await setUp(t);
  pull.head = { sha: "c".repeat(40) };
  await poll();
  assert.equal(store.get(id).status, "awaiting_approval", "their commit alone changes nothing");
  Object.assign(pull, { merged: true, state: "closed" });
  await poll();
  assert.deepEqual([store.get(id).status, merges, note()], ["done", [], "PR #7 was approved and merged by a reviewer"]);
});

test("approve after a crash between the merge and its record doesn't merge again", async (t) => {
  const { ctx, store, id, merges, pull } = await setUp(t);
  Object.assign(pull, { merged: true, state: "closed" });
  await approveFix(ctx, id);
  assert.deepEqual([store.get(id).status, merges], ["done", []]);
});

test("reject leaves the PR to a person, and a requeue tells Tirion why", async (t) => {
  const { ctx, store, id, merges, note } = await setUp(t);
  await rejectFix(ctx, id, "breaks the login page");
  assert.deepEqual([store.get(id).status, note(), merges], ["needs_human", "rejected by a person: breaks the login page", []]);
  requeueFindings(store, [id]);
  assert.equal(store.get(id).status, "retry");
  assert.match(store.fixBranch(id).failure_context, /breaks the login page/);
});

test("a gate that fails while a fix waits for approval sends it back", async (t) => {
  const { store, id, gate, poll } = await setUp(t);
  gate.result = "FAIL";
  await poll();
  assert.equal(store.get(id).status, "retry");
});

test("with guardrails off, what waited for approval is merged once its gate passes", async (t) => {
  const { ctx, store, id, merges, poll } = await setUp(t);
  ctx.config.guardrails = false;
  await poll();
  assert.deepEqual([store.get(id).status, merges], ["done", [`7 ${HEAD}`]]);
});

test("a store from before approvals gains the status and keeps its findings", (t) => {
  const path = join(tempDir(t), "findings.sqlite");
  const before = new FindingsStore(path);
  const pending = pendingFinding(before);
  before.close();
  const db = new DatabaseSync(path);
  const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'findings'").get();
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec(sql.replace(/CREATE TABLE "?findings"?/, "CREATE TABLE old").replace(" 'awaiting_approval',", ""));
  db.exec("INSERT INTO old SELECT * FROM findings; DROP TABLE findings; ALTER TABLE old RENAME TO findings;");
  assert.throws(() => db.exec("UPDATE findings SET status = 'awaiting_approval'"), /CHECK/);
  db.close();

  const after = new FindingsStore(path);
  try {
    assert.deepEqual(after.get(pending.id), pending);
    assert.equal(after.transition(pending, "awaiting_approval").status, "awaiting_approval");
    assert.throws(() => after.transition(after.get(pending.id), "in_progress"), /not an allowed transition/);
  } finally {
    after.close();
  }
});
