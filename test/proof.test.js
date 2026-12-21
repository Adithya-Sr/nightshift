import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { createFixer } from "../src/agents/fixer.js";
import { createGatekeeper } from "../src/agents/gatekeeper.js";
import { loadConfig } from "../src/config.js";
import { describeFixPull } from "../src/fix-prs.js";
import { GitRepo } from "../src/git.js";
import { writeMainReport } from "../src/main-report.js";
import { renderReport } from "../src/markdown.js";
import { runAlone } from "../src/omega.js";
import { NOT_REPRODUCED, proofPlan } from "../src/proof.js";
import { GIT_ENV, createRepo, git, pendingFinding, tempDir, tempStore } from "./helpers.js";

Object.assign(process.env, GIT_ENV);

// Reports "ok", and the test in proof.test.cjs if there is one, which passes when its run() returns true.
const SUITE = `
  const fs = require("node:fs");
  const cases = ['<testcase name="ok"/>'];
  if (fs.existsSync("proof.test.cjs")) {
    const { name, run } = require("./proof.test.cjs");
    cases.push('<testcase name="' + name + '">' + (run() ? "" : "<failure/>") + "</testcase>");
  }
  fs.writeFileSync(process.argv[2], "<testsuite>" + cases.join("") + "</testsuite>");
`;
const BROKEN = "module.exports = { total: () => 2 };\n";
const FIXED = "module.exports = { total: () => 4 };\n";
const proofTest = (run) => `module.exports = { name: "nightshift: the total counts the quantity", run: () => ${run} };\n`;
const REPRODUCES = proofTest(`require("./app.js").total() === 4`);
const SECTION = "Prove the problem before you fix it";

const vulnerability = (file = "app.js") => ({
  type: "cve",
  identity: { issue: file },
  detail: { message: "Total ignores quantity", severity: "MAJOR", issueType: "VULNERABILITY", component: `p:${file}` }
});
const aiBug = {
  type: "code_bug",
  identity: { file: "app.js", title: "Total ignores quantity" },
  detail: { title: "Total ignores quantity", kind: "Bug", severity: "MAJOR", file: "app.js", line: 1, trigger: "Order two of one item." }
};

/** A Fixer on a real repository whose Tirion writes `files`. Guardrails are off, so AI bugs are fixed too. */
function setUp(t, files) {
  const dir = tempDir(t);
  const { origin, repoPath } = createRepo(dir, { "app.js": BROKEN, "suite.cjs": SUITE });
  const config = loadConfig({ NIGHTSHIFT_HOME: dir, TARGET_REPO_PATH: repoPath, GUARDRAILS: "FALSE", TEST_COMMAND: "node suite.cjs {report}" });
  const prompts = [];
  const tirion = async (prompt, cwd) => {
    prompts.push(prompt);
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, name)), { recursive: true });
      writeFileSync(join(cwd, name), text);
    }
  };
  const store = tempStore(t);
  const ctx = { config, store, git: new GitRepo(config), tirion, log: () => {} };
  const fix = () => runAlone(createFixer(ctx));
  const report = () => {
    store.startScan();
    store.finishScan();
    writeMainReport(ctx);
    return readFileSync(join(dir, "reports", "main.md"), "utf8");
  };
  return { origin, store, prompts, fix, report };
}

test("a test that fails before the fix and passes on it proves the fix", async (t) => {
  const { origin, store, prompts, fix, report } = setUp(t, { "proof.test.cjs": REPRODUCES, "app.js": FIXED });
  const { id } = store.addFinding(vulnerability());
  assert.deepEqual((await fix()).errors, []);
  const finding = store.get(id);
  assert.equal(finding.status, "pending_gate");
  assert.deepEqual(finding.proof, { status: "proven", text: "reproduced on main: failed as expected; on the fix: passed" });
  assert.match(prompts[0], new RegExp(`${SECTION}[\\s\\S]*name must start with "nightshift:"`));
  assert.match(git(origin, "ls-tree", "--name-only", finding.branch), /proof\.test\.cjs/);
  assert.match(report(), /- \*\*Proof:\*\* reproduced ❌ -> fixed ✅ -> Sonar gate pending\n/);
});

for (const [name, files, reason] of [
  ["passes before the fix", { "proof.test.cjs": proofTest("true"), "app.js": FIXED }, "the nightshift: test passed on the base commit"],
  ["isn't written", { "app.js": FIXED }, "Tirion added no test named nightshift:"],
  ["can't be written, so Tirion changes nothing", {}, "Tirion couldn't write a test that fails before the fix"]
]) {
  test(`a fix whose test ${name} isn't pushed, and an AI finding becomes unconfirmed`, async (t) => {
    const { origin, store, prompts, fix, report } = setUp(t, files);
    const { id } = store.addFinding(aiBug);
    await fix();
    const finding = store.get(id);
    assert.deepEqual([finding.status, finding.branch, store.transitions(id).at(-1).note], ["needs_human", null, NOT_REPRODUCED]);
    assert.deepEqual(finding.proof, { status: "not_reproduced", reason });
    assert.match(prompts[0], /BEGIN WHEN IT HAPPENS ---\nOrder two of one item\./);
    assert.equal(git(origin, "for-each-ref", "refs/heads/nightshift"), "", "nothing is pushed");
    const text = report();
    assert.match(text, /### 1\. Total ignores quantity \(unconfirmed\)\n/);
    assert.ok(text.includes(`- **Proof:** couldn't reproduce: ${reason}`));
  });
}

test("a finding that a test can't show skips the proof, and the report says so", async (t) => {
  const { store, prompts, fix, report } = setUp(t, { ".github/workflows/ci.yml": "pinned: true\n" });
  const { id } = store.addFinding(vulnerability(".github/workflows/ci.yml"));
  await fix();
  assert.equal(store.get(id).status, "pending_gate");
  assert.deepEqual(store.get(id).proof, { status: "skipped", reason: "it's in GitHub's repository settings or Actions" });
  assert.doesNotMatch(prompts[0], new RegExp(SECTION));
  assert.match(report(), /- \*\*Proof:\*\* proof skipped: it's in GitHub's repository settings or Actions\n/);
});

test("only vulnerabilities and bugs get a proof, and PROOF_TESTS turns it off", () => {
  const sonar = (issueType, component = "p:src/a.js") => ({ type: "cve", detail: { issueType, component } });
  assert.deepEqual(proofPlan(sonar("VULNERABILITY"), true), { run: true });
  assert.deepEqual(proofPlan(sonar("BUG"), true), { run: true });
  assert.deepEqual(proofPlan(sonar(undefined), true), { run: true }, "stores from before issue types were saved");
  assert.equal(proofPlan(sonar("CODE_SMELL"), true), undefined);
  for (const type of ["flaky_test", "hotspot", "attack_surface"]) assert.equal(proofPlan({ type, detail: { file: "a.js" } }, true), undefined);
  assert.deepEqual(proofPlan(sonar("BUG", "p:web/site.css"), true), { skip: "it's in a style sheet" });
  assert.deepEqual(proofPlan(sonar("VULNERABILITY", "p:package.json"), true), { skip: "it's a dependency version" });
  assert.equal(proofPlan(sonar("VULNERABILITY"), false), undefined);
  assert.equal(loadConfig({}).proofTests, true);
  assert.equal(loadConfig({ PROOF_TESTS: "false" }).proofTests, false);
  assert.throws(() => loadConfig({ PROOF_TESTS: "no" }), /PROOF_TESTS must be/);
});

test("the PR body shows each proof, and the gate's result once it passes", async (t) => {
  const proven = { id: "cve-1", status: "pending_gate", detail: { file: "app.js" }, proof: { status: "proven", text: "x" } };
  const skipped = { id: "cve-2", status: "pending_gate", detail: { file: "ci.yml" }, proof: { status: "skipped", reason: "it's in configuration" } };
  const { body } = describeFixPull({ base: "main", members: [proven, skipped], needsReview: false });
  assert.match(body, /- `cve-1` in `app\.js`: reproduced ❌ -> fixed ✅ -> Sonar gate pending\n- `cve-2` in `ci\.yml`: proof skipped: it's in configuration/);

  const store = tempStore(t);
  const { id } = pendingFinding(store);
  store.update(id, { proof: { status: "proven", text: "x" } });
  const bodies = [];
  const pull = { number: 7, state: "open", merged: false, mergeable_state: "clean", head: { sha: "a".repeat(40) } };
  const github = {
    findPullRequest: async () => undefined,
    createPullRequest: async ({ body: text }) => (bodies.push(text), pull),
    updatePullRequest: async (number, { body: text }) => void bodies.push(text),
    getPullRequest: async () => pull,
    mergePullRequest: async () => Object.assign(pull, { merged: true })
  };
  const config = { baseBranch: "main", retryLimit: 2, waitMs: 0, risk: { severity: "CRITICAL", paths: [] }, guardrails: true };
  await runAlone(createGatekeeper({ config, store, github, sonar: { pullRequestGate: async () => ({ result: "PASS" }) }, log: () => {} }));
  assert.equal(store.get(id).status, "done");
  assert.match(bodies[0], /Sonar gate pending/);
  assert.match(bodies.at(-1), /reproduced ❌ -> fixed ✅ -> Sonar gate ✅/);
});

test("a pull request report shows the proof", () => {
  const text = renderReport({
    pull: { number: 1, title: "t", state: "open", html_url: "u", head: { ref: "h", sha: "s" }, base: { ref: "b" } },
    repository: "o/r",
    checks: [],
    problems: [{ kind: "Bug", severity: "MAJOR", title: "a", source: "Tirion", sections: [], proof: "reproduced ❌ -> fixed ✅ -> Sonar gate ✅" }],
    at: "now"
  });
  assert.match(text, /- \*\*Proof:\*\* reproduced ❌ -> fixed ✅ -> Sonar gate ✅\n/);
});
