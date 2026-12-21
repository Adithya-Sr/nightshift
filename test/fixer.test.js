import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createFixer } from "../src/agents/fixer.js";
import { loadConfig } from "../src/config.js";
import { GitRepo } from "../src/git.js";
import { runAlone } from "../src/omega.js";
import { childEnv } from "../src/proc.js";
import { knownFlakyTests } from "../src/flaky.js";
import { buildCodeReviewPrompt, buildPrompt, buildReviewPrompt } from "../src/prompts.js";
import { TirionError, tirionArgs } from "../src/tirion.js";
import { GIT_ENV, createRepo, cve, git, pendingFinding, submitted, tempDir, tempStore } from "./helpers.js";

Object.assign(process.env, GIT_ENV);

const runFixer = (ctx) => runAlone(createFixer(ctx));

function fixerContext(t, tirion, { files = {}, env = {} } = {}) {
  const dir = tempDir(t);
  const { origin, repoPath } = createRepo(dir, { "app.js": "old\n", ...files });
  const config = { ...loadConfig({ TARGET_REPO_PATH: repoPath, PROOF_TESTS: "FALSE", ...env }), dataDir: join(dir, "data") };
  const store = tempStore(t);
  return { origin, repoPath, ctx: { config, store, git: new GitRepo(config), tirion, log: () => {} } };
}

test("a fix is claimed before Tirion runs, then pushed to a branch for main's fixes", async (t) => {
  let during;
  const { ctx, origin, repoPath } = fixerContext(t, async (prompt, cwd) => {
    during = ctx.store.list()[0];
    writeFileSync(join(cwd, "app.js"), "fixed\n");
  });
  const { id } = ctx.store.addFinding(cve);
  assert.deepEqual((await runFixer(ctx)).errors, []);
  assert.deepEqual([during.status, during.attempt], ["in_progress", 1]);
  const finding = ctx.store.get(id);
  assert.equal(finding.status, "pending_gate");
  assert.match(finding.branch, /^nightshift\/main-\d{8}T\d{6}Z$/);
  assert.equal(git(origin, "rev-parse", finding.branch), finding.head_sha);
  assert.equal(git(origin, "show", `${finding.branch}:app.js`), "fixed");
  assert.equal(git(repoPath, "show", "main:app.js"), "old");
  assert.equal(git(repoPath, "worktree", "list").split("\n").length, 1);
});

test("each finding gets its own prompt", async (t) => {
  const prompts = [];
  const { ctx } = fixerContext(t, async (prompt, cwd) => {
    prompts.push(prompt);
    writeFileSync(join(cwd, "app.js"), prompt);
  });
  ctx.store.addFinding({ type: "cve", identity: { n: 1 }, detail: { message: "ISSUE-ONE", severity: "MAJOR" } });
  ctx.store.addFinding({ type: "flaky_test", identity: { n: 2 }, detail: { name: "ISSUE-TWO" } });
  await runFixer(ctx);
  assert.equal(prompts.length, 2);
  const subjects = prompts.map((prompt) => /BEGIN FINDING ---([\s\S]*)--- END FINDING/.exec(prompt)[1]);
  for (const subject of subjects) assert.notEqual(subject.includes("ISSUE-ONE"), subject.includes("ISSUE-TWO"));
});

const flakyTest = (name = "sometimes") => {
  const identity = { suite: "", name, classname: "", file: "" };
  return { type: "flaky_test", identity, detail: { ...identity, file: "", passed: 3, failed: 2 } };
};

test("flaky tests are fixed first, and every prompt names the open ones and the rules for tests", async (t) => {
  const prompts = [];
  const { ctx } = fixerContext(t, async (prompt, cwd) => {
    prompts.push(prompt);
    writeFileSync(join(cwd, `fix-${prompts.length}.txt`), "x");
  });
  ctx.store.addFinding(cve);
  const named = flakyTest();
  ctx.store.addFinding({ ...named, detail: { ...named.detail, file: "test/a.test.js" } });
  await runFixer(ctx);
  assert.match(prompts[0], /^Fix the root cause of the one flaky test/);
  assert.match(prompts[1], /^Fix the one vulnerability/);
  for (const prompt of prompts) {
    assert.ok(prompt.includes("- sometimes (test/a.test.js)"));
    assert.ok(prompt.includes("These tests are known to be flaky. A failure in them is not caused by your change. Don't try to fix them unless that is your task, and don't stop because they fail."));
    assert.ok(prompt.includes("Run tests in the foreground with a timeout, for example node --test --test-timeout=60000. Don't start background processes, servers or watchers, and don't loop over test runs."));
  }
});

test("review prompts carry the same rules, and no list when no flaky test is open", () => {
  const flaky = [{ name: "sometimes", file: "a.test.js" }];
  const pull = { title: "T", body: "B" };
  for (const prompt of [buildCodeReviewPrompt("list.json", flaky), buildReviewPrompt(pull, "x.diff", { flaky })]) {
    assert.match(prompt, /Run tests in the foreground[\s\S]*known to be flaky[\s\S]*- sometimes \(a\.test\.js\)/);
  }
  for (const prompt of [buildCodeReviewPrompt("list.json"), buildReviewPrompt(pull, "x.diff"), buildPrompt({ type: "cve", detail: {} })]) {
    assert.match(prompt, /Run tests in the foreground/);
    assert.doesNotMatch(prompt, /known to be flaky/);
  }
});

test("a fixed flaky test is no longer listed", (t) => {
  const store = tempStore(t);
  const { id } = store.addFinding(flakyTest());
  assert.deepEqual(knownFlakyTests(store).map(({ name }) => name), ["sometimes"]);
  store.addFixBranch({ branch: "b", sourcePr: null, base: null });
  store.transition(submitted(store, id, "b", "a".repeat(40)), "done");
  assert.deepEqual(knownFlakyTests(store), []);
});

test("a flaky fix that joins a branch with a failed gate keeps the gate's report for the correction", async (t) => {
  const prompts = [];
  const { ctx } = fixerContext(t, async (prompt, cwd) => {
    prompts.push(prompt);
    writeFileSync(join(cwd, `fix-${prompts.length}.txt`), "x");
  });
  ctx.github = { getPullRequest: async () => ({ state: "open" }) };
  const branch = "nightshift/main-1";
  const { store } = ctx;
  store.addFixBranch({ branch, sourcePr: null, base: null });
  const [id] = [cve, { ...cve, identity: { issue: "B" } }].map((finding) => submitted(store, store.addFinding(finding).id, branch, "a".repeat(40)).id);
  store.savePullRequest(branch, { number: 7, described: 2 });
  store.transition(store.get(id), "retry", { branchPatch: { failed_gates: 1, failure_context: "new_coverage: 10" } });
  store.addFinding(flakyTest());
  await runFixer(ctx);
  assert.match(prompts[0], /^Fix the root cause of the one flaky test/);
  assert.doesNotMatch(prompts[0], /new_coverage/);
  assert.match(prompts[1], /new_coverage: 10/);
  assert.equal(store.fixBranch(branch).failure_context, null);
  assert.deepEqual(store.members(branch).map(({ status }) => status), ["pending_gate", "pending_gate", "pending_gate"]);
});

// A test suite whose results are in results.json, so that a fix can decide them. It also leaves a file behind.
const SUITE = `
  const { readFileSync, writeFileSync } = require("node:fs");
  const results = Object.entries(JSON.parse(readFileSync("results.json", "utf8")));
  writeFileSync("byproduct.txt", "x");
  writeFileSync(process.argv[2], results.map(([name, ok]) => '<testcase name="' + name + '">' + (ok ? "" : "<failure/>") + "</testcase>").join(""));
`;
const GAVE_UP = { answer: "", editsBlocked: false, gaveUp: "check failed: npm test", output: "RAW" };

for (const [name, { before = { works: true, sometimes: true }, after, outcome, subject = cve, status, reason }] of [
  ["a known flaky test that fails doesn't fail the fix", { after: { works: true, sometimes: false }, status: "pending_gate" }],
  ["a fix that Tirion gave up on is used if only a known flaky test fails", { after: { works: true, sometimes: false }, outcome: GAVE_UP, status: "pending_gate" }],
  ["a test that the fix breaks fails it", { after: { works: false, sometimes: false }, status: "failed", reason: "test failed: works" }],
  ["a test that failed before the fix doesn't count", { before: { works: false }, after: { works: false }, status: "pending_gate" }],
  ["a fix after which no test runs fails", { after: {}, status: "failed", reason: "test failed: the test run reported no tests" }],
  ["a fix that Tirion gave up on isn't used if the tests can't run at all", { before: {}, after: {}, outcome: GAVE_UP, status: "failed", reason: "check failed: npm test" }],
  ["a flaky test's own fix has to make it pass", { before: { sometimes: false }, after: { sometimes: false }, subject: flakyTest(), status: "failed", reason: "test failed: sometimes" }]
]) {
  test(name, async (t) => {
    const tirion = async (prompt, cwd) => {
      writeFileSync(join(cwd, "results.json"), JSON.stringify(after));
      writeFileSync(join(cwd, "app.js"), "fixed\n");
      return outcome;
    };
    const files = { "suite.cjs": SUITE, "results.json": JSON.stringify(before) };
    const { ctx, origin } = fixerContext(t, tirion, { files, env: { TEST_COMMAND: "node suite.cjs {report}" } });
    const { id } = ctx.store.addFinding(subject);
    if (subject === cve) {
      // Already looked at by a person, so that the Fixer leaves it alone here.
      const known = ctx.store.addFinding(flakyTest()).id;
      ctx.store.transition(ctx.store.get(known), "needs_human", { note: "x" });
    }
    assert.deepEqual((await runFixer(ctx)).errors, []);
    const finding = ctx.store.get(id);
    assert.equal(finding.status, status);
    if (reason !== undefined) assert.equal(ctx.store.transitions(id).at(-1).note, reason);
    if (status === "pending_gate") assert.doesNotMatch(git(origin, "ls-tree", "--name-only", finding.branch), /byproduct/);
  });
}

test("the setup command runs before Tirion, and a failing one fails the fix", async (t) => {
  const ready = [];
  const tirion = async (prompt, cwd) => {
    ready.push(existsSync(join(cwd, "ready")));
    writeFileSync(join(cwd, "app.js"), "fixed\n");
  };
  const files = { ".gitignore": "ready\n", "setup.cjs": `require("node:fs").writeFileSync("ready", "");`, "broken.cjs": `console.error("no registry"); process.exit(3);` };
  const working = fixerContext(t, tirion, { files, env: { TEST_SETUP_COMMAND: "node setup.cjs" } }).ctx;
  working.store.addFinding(cve);
  await runFixer(working);
  assert.deepEqual(ready, [true]);

  const broken = fixerContext(t, tirion, { files, env: { TEST_SETUP_COMMAND: "node broken.cjs" } }).ctx;
  const { id } = broken.store.addFinding(cve);
  await runFixer(broken);
  const { note, output } = broken.store.transitions(id).at(-1);
  assert.deepEqual([broken.store.get(id).status, note, ready.length], ["failed", "setup failed", 1]);
  assert.match(output, /no registry/);
});

for (const [name, tirion, reason] of [
  ["a Tirion error", async () => { throw new Error("Tirion exited with code 1"); }, /code 1/],
  ["a timeout", async () => { throw new TirionError("timed out after 15 min", "RAW"); }, /^timed out after 15 min$/],
  ["no changes", async () => {}, /^no change made$/]
]) {
  test(`${name} marks the finding failed and pushes nothing`, async (t) => {
    const { ctx, origin } = fixerContext(t, tirion);
    const { id } = ctx.store.addFinding(cve);
    await runFixer(ctx);
    assert.equal(ctx.store.get(id).status, "failed");
    assert.match(ctx.store.transitions(id).at(-1).note, reason);
    assert.equal(git(origin, "branch", "--list", "nightshift/*"), "");
  });
}

test("a failed push resumes later without running Tirion again", async (t) => {
  let runs = 0;
  const { ctx } = fixerContext(t, async (prompt, cwd) => {
    runs += 1;
    writeFileSync(join(cwd, "app.js"), "fixed\n");
  });
  const { id } = ctx.store.addFinding(cve);
  const push = ctx.git.push.bind(ctx.git);
  ctx.git.push = async () => { throw new Error("offline"); };
  assert.equal((await runFixer(ctx)).errors.length, 1);
  assert.equal(ctx.store.get(id).status, "in_progress");
  ctx.git.push = push;
  assert.deepEqual((await runFixer(ctx)).errors, []);
  assert.deepEqual([ctx.store.get(id).status, ctx.store.get(id).attempt, runs], ["pending_gate", 1, 1]);
});

test("commits Tirion makes itself become part of the one fix commit", async (t) => {
  const { ctx, origin } = fixerContext(t, async (prompt, cwd) => {
    git(cwd, "checkout", "--quiet", "-b", "side");
    writeFileSync(join(cwd, "app.js"), "fixed\n");
    git(cwd, "commit", "--quiet", "-am", "mine");
  });
  const { id } = ctx.store.addFinding(cve);
  await runFixer(ctx);
  const { branch } = ctx.store.get(id);
  assert.equal(git(origin, "rev-list", "--count", `main..${branch}`), "1");
  assert.equal(git(origin, "show", `${branch}:app.js`), "fixed");
});

test("an interrupted push holds back the other fixes for its branch, so no commit is lost", async (t) => {
  let runs = 0;
  const { ctx, origin } = fixerContext(t, async (prompt, cwd) => {
    runs += 1;
    writeFileSync(join(cwd, `fix-${runs}.txt`), "x");
  });
  ctx.store.addFinding(cve);
  ctx.store.addFinding({ ...cve, identity: { issue: "B" } });
  const push = ctx.git.push.bind(ctx.git);
  ctx.git.push = async () => { throw new Error("offline"); };
  await runFixer(ctx);
  assert.deepEqual([runs, ctx.store.list().map(({ status }) => status).sort()], [1, ["in_progress", "new"]]);
  ctx.git.push = push;
  await runFixer(ctx);
  const [{ branch }, other] = ctx.store.list();
  assert.deepEqual([runs, other.branch], [2, branch]);
  assert.equal(git(origin, "rev-list", "--count", `main..${branch}`), "2");
});

test("a correction that changes nothing goes back to the gate with its fix", async (t) => {
  const { ctx } = fixerContext(t, async () => {});
  const { id } = pendingFinding(ctx.store);
  ctx.store.savePullRequest(id, { number: 7, described: 1 });
  ctx.store.transition(ctx.store.get(id), "retry", { branchPatch: { failed_gates: 1, failure_context: "new_coverage: 10" } });
  await runFixer(ctx);
  assert.deepEqual([ctx.store.get(id).status, ctx.store.fixBranch(id).failed_gates], ["pending_gate", 1]);
  assert.match(ctx.store.transitions(id).at(-1).note, /^couldn't correct the failed gate/);
});

test("a retry prompt carries the gate failure", () => {
  const finding = { type: "cve", detail: { message: "m" } };
  assert.match(buildPrompt(finding, "new_coverage: 10"), /new_coverage: 10/);
  assert.doesNotMatch(buildPrompt(finding, null), /quality gate/);
});

test("Tirion is called with --prompt and only the options that are set", () => {
  assert.deepEqual(tirionArgs({ timeoutSeconds: 60 }, "fix"), ["--timeout", "60", "--prompt", "fix"]);
  const { timeoutSeconds, allowNetwork } = loadConfig({ TIRION_ALLOW_NETWORK: "registry.npmjs.org, github.com," }).tirion;
  assert.equal(timeoutSeconds, 15 * 60);
  assert.deepEqual(loadConfig({}).tirion.allowNetwork, []);
  // Tirion refuses to start if --allow-network is repeated.
  assert.deepEqual(tirionArgs({ timeoutSeconds: 60, access: "auto", allowNetwork }, "fix"), [
    "--timeout", "60", "--access", "auto", "--allow-network=registry.npmjs.org,github.com", "--prompt", "fix"
  ]);
});

test("child processes don't get the API tokens", (t) => {
  Object.assign(process.env, { SONAR_TOKEN: "s", GITHUB_TOKEN: "g" });
  t.after(() => {
    delete process.env.SONAR_TOKEN;
    delete process.env.GITHUB_TOKEN;
  });
  const env = childEnv();
  assert.equal(env.SONAR_TOKEN, undefined);
  assert.equal(env.GITHUB_TOKEN, undefined);
});
