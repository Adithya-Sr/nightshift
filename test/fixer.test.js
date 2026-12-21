import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createFixer } from "../src/agents/fixer.js";
import { loadConfig } from "../src/config.js";
import { GitRepo } from "../src/git.js";
import { runAlone } from "../src/omega.js";
import { childEnv } from "../src/proc.js";
import { buildPrompt } from "../src/prompts.js";
import { tirionArgs } from "../src/tirion.js";
import { GIT_ENV, createRepo, cve, git, pendingFinding, tempDir, tempStore } from "./helpers.js";

Object.assign(process.env, GIT_ENV);

const runFixer = (ctx) => runAlone(createFixer(ctx));

function fixerContext(t, tirion) {
  const dir = tempDir(t);
  const { origin, repoPath } = createRepo(dir, { "app.js": "old\n" });
  const config = { ...loadConfig({ TARGET_REPO_PATH: repoPath }), dataDir: join(dir, "data") };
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
  for (const prompt of prompts) assert.notEqual(prompt.includes("ISSUE-ONE"), prompt.includes("ISSUE-TWO"));
});

for (const [name, tirion, reason] of [
  ["a Tirion error", async () => { throw new Error("Tirion exited with code 1"); }, /code 1/],
  ["no changes", async () => {}, /without changing any files/]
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
  assert.deepEqual(tirionArgs({ timeoutSeconds: 60, access: "auto", allowNetwork: "registry.npmjs.org" }, "fix"), [
    "--timeout", "60", "--access", "auto", "--allow-network=registry.npmjs.org", "--prompt", "fix"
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
