import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { exitReason, isTestCheck, noChangesReason, reasonFromOldNote, timedOutReason } from "../src/failure.js";
import { rebuildLifecycleLogs, writeNightFindingLogs } from "../src/log.js";
import { FindingsStore } from "../src/store.js";
import { execute, readOutcome, runTirion } from "../src/tirion.js";
import { cve, tempDir, tempStore } from "./helpers.js";

const DENIED = "tool: shell, npm ci --prefix frontend, denied: the up-front headless network posture did not permit this request";
const stillFails = (check) => `warning: stopped early. The check \`shell: ${check}\` still fails, continue it in the session with \`tirion --resume s\``;

test("each way a Tirion run fails has a short reason", () => {
  assert.equal(timedOutReason(15 * 60), "timed out after 15 min");
  assert.equal(timedOutReason(90), "timed out after 1.5 min");
  assert.equal(exitReason(1, `tool: grep, x\n${DENIED}\n${stillFails("npm run typecheck")}`), "network denied: npm ci --prefix frontend");
  assert.equal(exitReason(1, stillFails("npm run typecheck")), "check failed: npm run typecheck");
  assert.equal(exitReason(1, `${DENIED}\nerror: quota exhausted; resets in 2h\nnext: wait`), "Tirion stopped: quota exhausted; resets in 2h");
  assert.equal(exitReason(7, "a\nlast words\n"), "Tirion exited with code 7: last words");
  assert.equal(exitReason(7, ""), "Tirion exited with code 7");
  assert.ok(exitReason(7, "x".repeat(5000)).length < 250);
});

test("a fix that changed nothing is explained in one line", () => {
  assert.equal(noChangesReason({ answer: "\n## **Not real:** `a` is safe.\n\nMore text." }), "no change made: Not real: a is safe.");
  assert.equal(noChangesReason({ answer: "I couldn't.", output: DENIED }), "network denied: npm ci --prefix frontend");
  assert.equal(noChangesReason({ answer: "x", editsBlocked: true }), "Tirion wasn't allowed to edit files");
  assert.equal(noChangesReason(undefined), "no change made");
});

test("only a failed test run leaves a fix for the crew to check", () => {
  for (const command of ["npm test", "npm --prefix backend test", "node --import tsx --test test/a.test.ts"]) assert.equal(isTestCheck(command), true, command);
  for (const command of ["npm run typecheck", "npm test && npm run build", "node node_modules/typescript/bin/tsc"]) assert.equal(isTestCheck(command), false, command);

  const result = (code, stderr) => ({ code, stderr, stdout: "done" });
  assert.equal(readOutcome(result(0, "")).gaveUp, undefined);
  assert.equal(readOutcome(result(1, stillFails("npm test"))).gaveUp, "check failed: npm test");
  assert.throws(() => readOutcome(result(1, stillFails("npm run typecheck"))), { message: "check failed: npm run typecheck", output: /still fails/ });
});

test("a Tirion that runs past the deadline is reported with the minutes it had", async (t) => {
  // Node stands in for Tirion.
  const waiting = ["-e", "console.log('RAW'); setInterval(() => {}, 1000)"];
  await assert.rejects(execute({ bin: process.execPath, timeoutSeconds: 6 }, waiting, tempDir(t)), {
    name: "TirionError",
    message: "timed out after 0.1 min",
    output: "RAW"
  });
});

test("a Tirion that exits with an error is reported with its last words", async (t) => {
  // Node refuses --timeout.
  await assert.rejects(runTirion({ bin: process.execPath, timeoutSeconds: 60 }, "x", tempDir(t)), { name: "TirionError", message: /^Tirion exited with code 9: / });
});

test("raw output is kept in the history log only", (t) => {
  const store = tempStore(t);
  const dir = tempDir(t);
  const { id } = store.addFinding(cve);
  const claimed = store.transition(store.get(id), "in_progress", { patch: { attempt: 1 } });
  store.transition(claimed, "failed", { note: "setup failed", output: "RAW one\nRAW two" });
  rebuildLifecycleLogs(dir, store);
  writeNightFindingLogs(join(dir, "night"), store.transitions(id));
  assert.match(readFileSync(join(dir, "history", `${id}.log`), "utf8"), /-> failed attempt=1 \| setup failed\n {4}RAW one\n {4}RAW two\n$/);
  const night = readFileSync(join(dir, "night", `${id}.log`), "utf8");
  assert.match(night, /\| setup failed\n$/);
  assert.doesNotMatch(night, /RAW/);
});

test("notes from before reasons were short are shortened once, and their output is kept", (t) => {
  const path = join(tempDir(t), "findings.sqlite");
  const raw = `Tirion exited with code 1: tool: grep, x\n${stillFails("npm test")}`;
  const before = new FindingsStore(path);
  const { id } = before.addFinding(cve);
  before.transition(before.transition(before.get(id), "in_progress", { patch: { attempt: 1 } }), "failed", { note: raw });
  before.close();
  const db = new DatabaseSync(path);
  db.exec("ALTER TABLE transitions DROP COLUMN output");
  db.close();

  for (let opened = 0; opened < 2; opened += 1) {
    const after = new FindingsStore(path);
    const { note, output } = after.transitions(id).at(-1);
    after.close();
    assert.deepEqual([note, output], ["check failed: npm test", raw]);
  }
  assert.equal(reasonFromOldNote("Tirion timed out: tool: x"), "timed out");
  assert.equal(reasonFromOldNote("TEST_SETUP_COMMAND failed: x"), "setup failed");
  assert.equal(reasonFromOldNote("Tirion finished without changing any files. It said: It's safe."), "no change made: It's safe.");
  assert.equal(reasonFromOldNote("PR #5 was closed"), "PR #5 was closed");
});
