import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { InMemoryDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { createNight } from "../src/night.js";
import { mortal, tempDir, tempStore } from "./helpers.js";

const HEAD = "a".repeat(40);
const MINUTE = 60_000;
const NIGHT = "night-20260301T210000Z";
const issue = (key) => ({ key, severity: "MAJOR", message: `Problem ${key}`, component: "p:src/app.js" });

/** A crew on a clock that only moves when someone waits. Every minute of it calls the night's timer. */
function setUp(t, env = {}) {
  const dir = tempDir(t);
  const clock = { ms: Date.parse("2026-03-01T21:00:00Z"), tick: undefined };
  const now = () => new Date(clock.ms);
  const pass = (ms) => {
    const end = clock.ms + ms;
    while (clock.ms < end) {
      clock.ms += MINUTE;
      clock.tick?.();
    }
  };
  const every = (_, work) => {
    clock.tick = work;
    return () => (clock.tick = undefined);
  };
  const state = { issues: [issue("I1")], onWait: () => {}, gate: { result: "PASS" } };
  const pull = { number: 7, state: "open", merged: false, mergeable_state: "clean", head: { sha: HEAD } };
  const settings = { NIGHTSHIFT_HOME: dir, SONAR_TOKEN: "t", SONAR_PROJECT_KEY: "p", NIGHT_HOURS: "3", GATE_POLL_SECONDS: "60", ...env };
  const ctx = {
    config: loadConfig(settings),
    store: tempStore(t, { clock: () => now().toISOString() }),
    runStore: new InMemoryDurableRunStore(),
    sonar: {
      openIssues: async () => state.issues,
      openHotspots: async () => [],
      rule: async () => undefined,
      pageFor: () => "url",
      pullRequestGate: async () => state.gate,
      gateFailureDetail: async () => "Failed conditions:\nnew_coverage: 10 (fails when LT 80)\nOpen issues on the PR:\njs:S1 at x"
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
    tirion: async () => pass(5 * MINUTE),
    log: () => {}
  };
  const sleep = async (ms) => {
    pass(ms);
    state.onWait();
  };
  const create = (more = {}, options = {}) => createNight({ ...ctx, ...more }, { now, sleep, every, ...options });
  const chain = async () => (await ctx.runStore.list()).map(({ agent }) => agent.id);
  const nightLog = () => readFileSync(join(dir, "runs", NIGHT, "night.log"), "utf8");
  const report = () => readFileSync(join(dir, "omega-reports", "2026-03-01_21-00-00_UTC", "report.md"), "utf8");
  return { dir, clock, pass, state, ctx, create, chain, nightLog, report };
}

const CYCLE = ["scanner", "fixer", "gatekeeper"];

test("a timed night scans, fixes and polls again until its hours have passed", async (t) => {
  const { clock, state, ctx, create, chain, nightLog } = setUp(t);
  state.onWait = () => {
    if (clock.ms >= Date.parse("2026-03-01T21:30:00Z")) state.issues = [issue("I1"), issue("I2")];
  };
  assert.deepEqual(await create().runNow(), { errors: [] });
  assert.equal(new Date(clock.ms).toISOString(), "2026-03-02T00:00:00.000Z");
  assert.deepEqual(await chain(), [...CYCLE, ...CYCLE, "scanner", "gatekeeper"]);
  assert.deepEqual(ctx.store.list().map(({ status }) => status), ["done", "done"]);

  const log = nightLog();
  assert.match(log, new RegExp(`^2026-03-01T21:00:00.000Z night ${NIGHT} started\n`));
  assert.deepEqual([...log.matchAll(/^\S+T(\d\d:\d\d)\S+ cycle (\d) (started|ended)/gm)].map(([, at, cycle, what]) => `${at} ${cycle} ${what}`), [
    "21:00 1 started", "22:00 1 ended", "22:00 2 started", "23:00 2 ended", "23:00 3 started", "00:00 3 ended"
  ]);
  assert.match(log, /cycle 1 ended: 1 found, 1 merged, 0 failed, 0 sent back, 0 sent to you\. Now 0 to fix/);
  const { id } = ctx.store.list()[0];
  assert.match(log, new RegExp(`${id} pending_gate -> done attempt=1 \\| gate passed, PR #7 merged\n`));
  assert.match(log, new RegExp(`T21:00:00.000Z Tirion started: ${id} attempt 1\n`));
  assert.match(log, new RegExp(`T21:05:00.000Z Tirion ended: ${id} attempt 1, after 5 min\n`));
  assert.equal([...log.matchAll(/ heartbeat: /g)].length, 18, "every 10 minutes for 3 hours");
  assert.match(log, /ended after 3 h, with 0 interruptions\n$/);
  assert.doesNotMatch(log, /no activity|RESUMED/);
});

test("a killed timed night continues the same night to the same end, and reports the gap", async (t) => {
  const { dir, clock, pass, ctx, create, chain, nightLog, report } = setUp(t);
  const { store: runStore, kill } = mortal(ctx.runStore);
  let started = false;
  const tirion = async () => {
    pass(25 * MINUTE);
    started = true;
    await new Promise(() => {});
  };
  void create({ tirion, runStore }).runNow();
  while (!started) await new Promise((resolve) => setTimeout(resolve, 5));
  kill();
  clock.tick = undefined;
  await new Promise((resolve) => setTimeout(resolve, 5));
  clock.ms = Date.parse("2026-03-01T22:33:00Z");

  await create().runNow();
  assert.equal(new Date(clock.ms).toISOString(), "2026-03-02T00:00:00.000Z");
  assert.deepEqual(readdirSync(join(dir, "runs")), [NIGHT]);
  assert.deepEqual((await chain()).slice(0, 4), [...CYCLE, "scanner"]);
  const log = nightLog();
  assert.match(log, new RegExp(`T22:33:00.000Z no activity from 21:25 to 22:33: the process wasn't running\n\\S+T22:33:00.000Z RESUMED night ${NIGHT} at cycle 1; 1 finding\\(s\\) in progress recovered\n`));
  const [{ id }] = ctx.store.list();
  assert.equal([...log.matchAll(new RegExp(`Z ${id} `, "g"))].length, ctx.store.transitions(id).length, "every status change once");

  const line = "interrupted at 21:25, Omega resumed at 22:33, 1 attempt repeated, nothing lost";
  assert.ok(report().includes(`| Interruption 1 | ${line} |`));
  assert.ok(report().includes(`- ${line} (no activity from 21:25 to 22:33: the process wasn't running)`));
});

test("a computer that slept is reported as a gap, without blaming a restart", async (t) => {
  const { clock, state, create, nightLog, report } = setUp(t);
  state.onWait = () => {
    state.onWait = () => {};
    clock.ms += 40 * MINUTE;
  };
  await create().runNow();
  const text = "no activity from 21:06 to 21:47: the computer was asleep or the process was suspended";
  assert.ok(nightLog().includes(text));
  assert.ok(report().includes(`| Interruption 1 | ${text} |`));
  assert.doesNotMatch(nightLog(), /RESUMED/);
});

test("an API that stays down is retried all night, and logged at most every 10 minutes", async (t) => {
  const { clock, ctx, create, nightLog } = setUp(t, { NIGHT_HOURS: "1" });
  ctx.github.getPullRequest = async () => {
    throw new Error("offline");
  };
  const { errors } = await create().runNow();
  assert.match(errors[0], /offline/);
  assert.equal(new Date(clock.ms).toISOString(), "2026-03-01T22:00:00.000Z");
  const logged = [...nightLog().matchAll(/ERROR gatekeeper: .*offline/g)].length;
  assert.ok(logged >= 5 && logged <= 7, `${logged} lines`);
  assert.equal(ctx.store.list()[0].status, "pending_gate");
});

test("a failed gate is reported with its conditions only", async (t) => {
  const { state, create, report } = setUp(t, { NIGHT_HOURS: "0" });
  state.gate = { result: "FAIL" };
  await create().runNow();
  assert.match(report(), /## Gate failed, sent back for another attempt\n\n[\s\S]*?\| Problem I1 \| `src\/app\.js` \| #7 \| new_coverage: 10 \(fails when LT 80\) \|/);
  assert.match(report(), /## Needs you\n\n[\s\S]*?\| gate failed \(2 of 2\): new_coverage: 10 \(fails when LT 80\) \|/);
});

test("the next night isn't queued while one is still open", async (t) => {
  const { clock, ctx, create } = setUp(t);
  const night = create({}, { watch: true });
  await night.queueDueNight();
  clock.ms += 24 * 60 * MINUTE;
  ctx.store.setScanState("open_night", "night-x");
  await night.controller.dispatchNext();
  assert.equal((await ctx.runStore.list()).length, 0);
});

test("the settings of a timed night are read and checked", () => {
  const { nightMs, scanIntervalMs } = loadConfig({});
  assert.deepEqual([nightMs, scanIntervalMs], [0, 60 * MINUTE]);
  assert.equal(loadConfig({ NIGHT_HOURS: "7.5" }).nightMs, 450 * MINUTE);
  for (const value of ["-1", "24", "x"]) assert.throws(() => loadConfig({ NIGHT_HOURS: value }), /NIGHT_HOURS/);
  assert.throws(() => loadConfig({ SCAN_INTERVAL_MINUTES: "0" }), /SCAN_INTERVAL_MINUTES/);
});
