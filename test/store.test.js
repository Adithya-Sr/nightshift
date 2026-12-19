import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { rebuildLifecycleLogs } from "../src/log.js";
import { acquireCrewLock } from "../src/store.js";
import { cve, pendingFinding, tempDir, tempStore } from "./helpers.js";

test("the same content is stored once, whatever order its keys are in", (t) => {
  const store = tempStore(t);
  const first = store.addFinding({ type: "cve", identity: { a: 1, b: 2 }, detail: { seen: 1 } });
  const second = store.addFinding({ type: "cve", identity: { b: 2, a: 1 }, detail: { seen: 2 } });
  assert.equal(first.created, true);
  assert.deepEqual(second, { id: first.id, created: false });
  assert.equal(store.list().length, 1);
  assert.equal(store.transitions(first.id).length, 1);
});

test("a finding starts as new with the requested fields", (t) => {
  const store = tempStore(t, { clock: () => "2026-01-02T03:04:05.000Z" });
  const finding = store.get(store.addFinding(cve).id);
  assert.equal(finding.type, "cve");
  assert.equal(finding.status, "new");
  assert.equal(finding.detected_at, "2026-01-02T03:04:05.000Z");
  assert.deepEqual(finding.detail, cve.detail);
});

test("a disallowed or stale transition changes nothing", (t) => {
  const store = tempStore(t);
  const fresh = store.get(store.addFinding(cve).id);
  assert.throws(() => store.transition(fresh, "done"), /not an allowed transition/);
  store.transition(fresh, "in_progress", { patch: { attempt: 1 } });
  assert.throws(() => store.transition(fresh, "in_progress", { patch: { attempt: 1 } }), /changed while/);
  assert.equal(store.get(fresh.id).attempt, 1);
  assert.equal(store.transitions(fresh.id).length, 2);
});

test("restarting a poll keeps when it started", (t) => {
  let now = 1;
  const store = tempStore(t, { clock: () => `t${now}` });
  const finding = pendingFinding(store);
  store.savePoll(finding, "WAITING");
  now = 2;
  store.savePoll(finding, "PASS");
  const poll = store.getPoll(finding);
  assert.deepEqual([poll.started_at, poll.last_polled_at, poll.last_result, poll.branch], ["t1", "t2", "PASS", finding.branch]);
});

test("a damaged lifecycle log is rebuilt from the store", (t) => {
  const store = tempStore(t);
  const dir = tempDir(t);
  const { id } = pendingFinding(store);
  rebuildLifecycleLogs(dir, store);
  const file = join(dir, "history", `${id}.log`);
  writeFileSync(file, "2026-01-01 half a li");
  rebuildLifecycleLogs(dir, store);
  const lines = readFileSync(file, "utf8").trim().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[2], /^\d{4}-\S+ \S+ in_progress -> pending_gate attempt=1$/);
});

test("only one crew can hold the lock", (t) => {
  const dir = tempDir(t);
  const release = acquireCrewLock(dir);
  assert.throws(() => acquireCrewLock(dir), /already running/);
  release();
  acquireCrewLock(dir)();
});
