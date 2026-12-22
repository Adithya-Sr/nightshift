import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import { costSection, costValue, fixCosts } from "../src/cost.js";
import { describeFixPull } from "../src/fix-prs.js";
import { writeMainReport } from "../src/main-report.js";
import { TirionError } from "../src/tirion.js";
import { RAW_OUTPUT, parseUsage, recordingTirion } from "../src/usage.js";
import { cve, tempDir, tempStore } from "./helpers.js";

// Lines from real nights, as Tirion printed them.
const LINES = [
  "Tirion ends the session tirion: incomplete after 1m 21s, 16 tool calls, 2 incomplete, 5 files, claude-opus-5-5, 220,174 input and 3,446 output tokens, $0.39, session sess_48d47677cf8f6314 warning: stopped early.",
  "session tirion: cancelled after 30m 00s, 7 tool calls, 2 incomplete, 2 files, claude-haiku-5-5, 149,846 input and 2,252 output tokens, $0.12, session sess_020da5643bd66acb error: interrupted by",
  "session tirion: failed after 55s, 7 tool calls, 1 failed, 3 files, claude-opus-5-5, 74,004 input and 1,751 output tokens, $0.18, session sess_b4f9921f3020dd28 error: quota exhausted"
];
const VALUE = { hoursPerFix: 1.5, hourlyCost: 60, currency: "USD" };

test("the model, tokens and cost are read from Tirion's summary line", () => {
  assert.deepEqual(parseUsage(LINES[0]), { model: "claude-opus-5-5", inputTokens: 220_174, outputTokens: 3446, costUsd: 0.39 });
  assert.deepEqual(parseUsage(LINES[1]), { model: "claude-haiku-5-5", inputTokens: 149_846, outputTokens: 2252, costUsd: 0.12 });
  assert.deepEqual(parseUsage(`tool: grep, x\n${LINES[0]}\n${LINES[2]}\n`), { model: "claude-opus-5-5", inputTokens: 74_004, outputTokens: 1751, costUsd: 0.18 }, "the last line counts");
  assert.deepEqual(parseUsage("x, 10 input and 2 output tokens, session s"), { model: "x", inputTokens: 10, outputTokens: 2, costUsd: null }, "no cost is unknown");
});

test("a run without a summary line is stored as unknown, never guessed", () => {
  const unknown = { model: null, inputTokens: null, outputTokens: null, costUsd: null };
  for (const output of [undefined, "", "tool: shell, npm test\nerror: quota exhausted"]) assert.deepEqual(parseUsage(output), unknown);
});

test("every fix and review run is stored with its cost, also when it fails", async (t) => {
  const store = tempStore(t);
  let second = 0;
  const now = () => new Date(Date.UTC(2026, 2, 1, 21, 0, (second += 30)));
  const review = Object.assign({ bugs: [] }, { [RAW_OUTPUT]: LINES[1] });
  const { tirion, tirionReview } = recordingTirion({ store, now }, {
    tirion: async (prompt) => {
      if (prompt === "fail") throw new TirionError("timed out after 15 min", LINES[2]);
      return { answer: "", output: LINES[0] };
    },
    tirionReview: async () => review
  });
  await tirion("fix", "dir", "label", { kind: "fix", findingId: "cve-1", attempt: 1 });
  await assert.rejects(tirion("fail", "dir", "label", { kind: "fix", findingId: "cve-1", attempt: 2 }), /timed out/);
  assert.equal(await tirionReview("p", {}, "dir", "label", { kind: "pr_review", prNumber: 7 }), review);
  assert.deepEqual(JSON.parse(JSON.stringify(review)), { bugs: [] }, "the raw output isn't saved with the review");
  const rows = store.tirionRuns().map(({ kind, finding_id: id, attempt, pr_number: pr, outcome, model, cost_usd: cost, started_at: from, ended_at: to }) => [kind, id, attempt, pr, outcome, model, cost, (Date.parse(to) - Date.parse(from)) / 1000]);
  assert.deepEqual(rows, [
    ["fix", "cve-1", 1, null, "finished", "claude-opus-5-5", 0.39, 30],
    ["fix", "cve-1", 2, null, "failed", "claude-opus-5-5", 0.18, 30],
    ["pr_review", null, null, 7, "finished", "claude-haiku-5-5", 0.12, 30]
  ]);
  const again = recordingTirion({ store }, { tirion });
  assert.equal(again.tirion, tirion, "a wrapped function isn't wrapped twice");
});

/** A store with a fix merged at its second attempt, one that failed, and two reviews, one of them without a cost. */
function history(t) {
  let minute = 0;
  const clock = () => new Date(Date.UTC(2026, 2, 1, 21, minute)).toISOString();
  const store = tempStore(t, { clock });
  const run = (kind, more, cost, minutes) => {
    const startedAt = clock();
    minute += minutes;
    store.saveTirionRun({ kind, ...more, startedAt, endedAt: clock(), outcome: "finished", model: "m", costUsd: cost });
  };
  // Before tonight: a review.
  run("code_review", {}, 0.5, 10);
  const since = clock();
  const merged = store.addFinding(cve).id;
  const failed = store.addFinding({ ...cve, identity: { issue: "B" } }).id;
  store.addFixBranch({ branch: "b", sourcePr: null, base: null });
  let finding = store.transition(store.get(merged), "in_progress", { patch: { attempt: 1, branch: "b" } });
  run("fix", { findingId: merged, attempt: 1 }, 0.4, 5);
  finding = store.transition(finding, "pending_gate", { patch: { head_sha: "a" } });
  finding = store.transition(finding, "retry", { note: "gate failed (1 of 2): x" });
  finding = store.transition(finding, "in_progress", { patch: { attempt: 2 } });
  run("fix", { findingId: merged, attempt: 2 }, 0.6, 5);
  finding = store.transition(finding, "pending_gate");
  store.transition(finding, "done");
  const other = store.transition(store.get(failed), "in_progress", { patch: { attempt: 1, branch: "b" } });
  run("fix", { findingId: failed, attempt: 1 }, 0.3, 10);
  store.transition(other, "failed", { note: "setup failed" });
  run("pr_review", { prNumber: 7 }, null, 10);
  return { store, since, merged, failed };
}

test("the cost and value add up, tonight and so far", (t) => {
  const { store, since, merged, failed } = history(t);
  const { tonight, soFar } = costValue({ store, value: VALUE, since });
  assert.deepEqual(tonight.total, { runs: 4, cost: 1.3, unknown: 1, seconds: 30 * 60 });
  assert.equal(tonight.merged, 1);
  assert.equal(tonight.perMerged.cost, 1);
  assert.deepEqual([tonight.failed.cost, tonight.failed.runs], [0.7, 2], "attempt 1 of the merged fix failed its gate, the other fix failed");
  assert.deepEqual([tonight.reviews.runs, tonight.reviews.cost, tonight.reviews.unknown], [1, 0, 1]);
  assert.deepEqual([tonight.hours, tonight.worth], [1.5, 90]);
  assert.equal(tonight.ratio.toFixed(2), (90 / 1.3).toFixed(2));
  assert.deepEqual([soFar.total.runs, soFar.total.cost.toFixed(2), soFar.reviews.cost], [5, "1.80", 0.5]);
  assert.deepEqual([...fixCosts(store, [merged, failed])].map(([id, { cost, runs }]) => [id, cost, runs]), [[merged, 1, 2], [failed, 0.3, 1]]);
  assert.equal(costValue({ store, value: { ...VALUE, currency: "EUR" } }).soFar.ratio, undefined, "costs in USD and value in EUR aren't compared");
});

test("the Cost and value section labels the estimates and shows unknown costs as a lower bound", (t) => {
  const { store, since } = history(t);
  const text = costSection(costValue({ store, value: VALUE, since }), VALUE).join("\n\n");
  for (const row of [
    "|  | Tonight | So far |",
    "| Tirion cost | at least $1.30 | at least $1.80 |",
    "| Tirion runs | 4, 1 without a cost line | 5, 1 without a cost line |",
    "| Tirion time | 30 min | 40 min |",
    "| Cost per merged fix, with all its attempts | $1.00 | $1.00 |",
    "| Cost of failed attempts | $0.70 | $0.70 |",
    "| Cost of code reviews | unknown | at least $0.50 |",
    "| Engineer hours saved (estimate) | 1.5 h | 1.5 h |",
    "| Value of those hours (estimate) | $90.00 | $90.00 |",
    "| Value to cost (estimate) | at most 69.2 to 1 | at most 50.0 to 1 |"
  ]) {
    assert.ok(text.includes(row), row);
  }
  assert.match(text, /1 run printed no cost, so the totals are lower than the real cost\. \*\*The value is an estimate from the settings, not a measurement:\*\* each merged fix saves 1\.5 hours of an engineer who costs \$60\.00 an hour/);
  const euros = costSection(costValue({ store, value: { ...VALUE, currency: "EUR" } }), { ...VALUE, currency: "EUR" }).join("\n");
  assert.match(euros, /\| Value of those hours \(estimate\) \| 90\.00 EUR \|/);
  assert.match(euros, /not compared: the value is in EUR, Tirion's cost in USD/);
});

test("reports/main.md has the section for the latest night", (t) => {
  const { store, since } = history(t);
  const dir = tempDir(t);
  store.startScan();
  store.finishScan();
  store.setScanState("latest_night", "night-x");
  store.setScanState("night:night-x", { startedAt: since, afterSeq: 0 });
  writeMainReport({ config: loadConfig({ NIGHTSHIFT_HOME: dir }), store });
  assert.match(readFileSync(join(dir, "reports", "main.md"), "utf8"), /## Cost and value\n\n\| {2}\| Latest night \| So far \|\n[\s\S]*\| Tirion cost \| at least \$1\.30 \| at least \$1\.80 \|\n[\s\S]*## What was checked/);
});

test("the PR body shows what each fix cost", () => {
  const members = [{ id: "cve-1", detail: { file: "a.js" } }, { id: "cve-2", detail: { file: "b.js" } }, { id: "cve-3", detail: { file: "c.js" } }];
  const costs = new Map([["cve-1", { runs: 2, cost: 1, unknown: 0 }], ["cve-2", { runs: 1, cost: 0, unknown: 1 }], ["cve-3", { runs: 0, cost: 0, unknown: 0 }]]);
  const { body } = describeFixPull({ base: "main", members, needsReview: false, costs });
  assert.match(body, /- `cve-1` in `a\.js`: Tirion cost \$1\.00 over 2 runs\n- `cve-2` in `b\.js`: Tirion cost unknown\n- `cve-3` in `c\.js`\n/);
});

test("the value settings are read and checked", () => {
  assert.deepEqual(loadConfig({}).value, VALUE);
  assert.deepEqual(loadConfig({ HOURS_SAVED_PER_FIX: "2", ENGINEER_HOURLY_COST: "80", CURRENCY: "eur" }).value, { hoursPerFix: 2, hourlyCost: 80, currency: "EUR" });
  assert.throws(() => loadConfig({ HOURS_SAVED_PER_FIX: "-1" }), /HOURS_SAVED_PER_FIX/);
  assert.throws(() => loadConfig({ CURRENCY: "dollars" }), /CURRENCY/);
});
