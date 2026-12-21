import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { InMemoryDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { isCrewPull } from "../src/fix-prs.js";
import { GitRepo } from "../src/git.js";
import { writeMainReport } from "../src/main-report.js";
import { createNight } from "../src/night.js";
import { updatePullRequestReports } from "../src/pr-reports.js";
import { FindingsStore } from "../src/store.js";
import { GIT_ENV, createRepo, git, pendingFinding, tempDir, tempStore } from "./helpers.js";

Object.assign(process.env, GIT_ENV);

const bug = (title, line) => ({ knownId: "", title, kind: "Bug", severity: "MAJOR", file: "cart.js", line, problem: "p", trigger: "t", impact: "i", fix: "f" });
const issue = (key) => ({ key, rule: "js:S1", type: "VULNERABILITY", severity: "MAJOR", message: `Problem ${key}`, component: "p:app.js", line: 1 });

/** A real repository with PR #5 by dev, and a GitHub that keeps the PRs the crew opens. Sonar only analyses PRs into main. */
function setUp(t) {
  const dir = tempDir(t);
  const { origin, repoPath } = createRepo(dir, { "app.js": "a\n", "cart.js": "one\n", "report.cjs": `require("node:fs").writeFileSync(process.argv[2], '<testcase name="ok"/>');` });
  const baseSha = git(repoPath, "rev-parse", "main");
  git(repoPath, "checkout", "--quiet", "-b", "cart");
  writeFileSync(join(repoPath, "cart.js"), "one\ntwo\n");
  git(repoPath, "commit", "--quiet", "-am", "Change the cart");
  git(repoPath, "push", "--quiet", "origin", "cart", "cart:refs/pull/5/head");
  const sha = git(repoPath, "rev-parse", "HEAD");
  git(repoPath, "checkout", "--quiet", "main");

  const loaded = loadConfig({
    NIGHTSHIFT_HOME: dir,
    TARGET_REPO_PATH: repoPath,
    GITHUB_REPOSITORY: "o/r",
    GITHUB_TOKEN: "t",
    SONAR_TOKEN: "t",
    SONAR_PROJECT_KEY: "p",
    CODE_REVIEW_RUNS: "0",
    GUARDRAILS: "FALSE",
    PROOF_TESTS: "FALSE",
    TEST_COMMAND: "node report.cjs {report}"
  });
  const config = { ...loaded, pollMs: 5, waitMs: 200, tests: { ...loaded.tests, runs: 1 } };
  const original = {
    number: 5,
    title: "Add a cart",
    body: "",
    state: "open",
    merged_at: null,
    html_url: "https://github.com/o/r/pull/5",
    user: { login: "dev" },
    head: { ref: "cart", sha, repo: { full_name: "o/r" } },
    base: { ref: "main", sha: baseSha }
  };
  const state = { original, opened: [], issues: [issue("I1"), issue("I2")], fixes: 0, reviews: 0, now: "2026-03-01T12:00:00Z" };
  const view = (pull) => ({ ...pull, head: { ref: pull.branch, sha: pull.merged ? pull.mergedSha : git(origin, "rev-parse", pull.branch), repo: { full_name: "o/r" } } });
  const byNumber = (number) => state.opened.find((pull) => pull.number === number);
  // Starts at state.now each night, then runs on, so that waiting for a gate comes to an end.
  const now = () => new Date(Date.parse(state.now) + Date.now() - state.startedAt);
  const store = tempStore(t, { clock: () => now().toISOString() });
  const ctx = {
    config,
    store,
    runStore: new InMemoryDurableRunStore(),
    git: new GitRepo(config),
    sonar: {
      openIssues: async () => state.issues,
      openHotspots: async () => [],
      rule: async () => undefined,
      pageFor: () => "url",
      pullRequestProblems: async () => ({ sha, issues: [], hotspots: [] }),
      pullRequestGate: async (number) => (byNumber(number).base === "main" ? { result: "PASS" } : { result: "WAITING", analysed: false, reason: "r" })
    },
    github: {
      pullRequestsToReport: async () => [state.original, ...state.opened.map(view)].filter((pull) => pull.state === "open"),
      findPullRequest: async (branch) => state.opened.filter((pull) => pull.branch === branch).map(view)[0],
      createPullRequest: async (request) => {
        const pull = { number: 6 + state.opened.length, state: "open", merged: false, mergeable_state: "clean", html_url: `https://github.com/o/r/pull/${6 + state.opened.length}`, ...request };
        state.opened.push(pull);
        return view(pull);
      },
      updatePullRequest: async (number, text) => void Object.assign(byNumber(number), text),
      getPullRequest: async (number) => view(byNumber(number)),
      mergePullRequest: async (number, mergedSha) => {
        git(origin, "update-ref", `refs/heads/${byNumber(number).base}`, mergedSha);
        Object.assign(byNumber(number), { merged: true, state: "closed", mergedSha });
      }
    },
    tirion: async (prompt, cwd) => {
      state.fixes += 1;
      writeFileSync(join(cwd, `fix-${state.fixes}.txt`), "x");
    },
    tirionReview: async () => {
      state.reviews += 1;
      return { summary: "Adds a cart.", bugs: [bug("First", 1), bug("Second", 2)] };
    },
    updateReport: () => {
      writeMainReport({ config, store });
      updatePullRequestReports({ config, store });
    },
    log: () => {}
  };
  const night = async () => {
    state.startedAt = Date.now();
    const { errors } = await createNight(ctx, { now }).runNow();
    assert.deepEqual(errors, []);
  };
  const latest = (folder, file) => readFileSync(join(dir, folder, readdirSync(join(dir, folder)).filter((name) => name !== "history").at(-1), file), "utf8");
  return { dir, origin, store, state, night, latest };
}

test("a night opens one PR per checked PR and one for main, and the reports say whose PR each refers to", async (t) => {
  const { dir, origin, store, state, night, latest } = setUp(t);
  await night();

  assert.equal(state.fixes, 4);
  assert.deepEqual(state.opened.map(({ base, title }) => [base, title]).sort(), [["cart", "Fix 2 problems in PR #5"], ["main", "Fix 2 problems in main"]]);
  const forPull = state.opened.find(({ base }) => base === "cart");
  const forMain = state.opened.find(({ base }) => base === "main");
  assert.match(forPull.body, /\*\*Refers to:\*\* #5, Add a cart\n- \*\*That pull request was made by:\*\* @dev\n- \*\*Merges into:\*\* `cart`/);
  assert.match(forMain.body, /already in `main`, not to one pull request/);
  for (const { base, branch, mergedSha } of [forPull, { ...forMain, base: "main" }]) {
    const from = base === "cart" ? "cart" : `${mergedSha}~2`;
    assert.equal(git(origin, "rev-list", "--count", `${from}..${branch}`), "2", "one commit per bug");
  }
  assert.deepEqual([forMain.merged, forPull.merged], [true, false]);
  const inPull = store.list().filter(({ source_pr: pr }) => pr === 5);
  assert.deepEqual(inPull.map(({ status }) => status), ["needs_human", "needs_human"]);
  assert.match(store.transitions(inPull[0].id).at(-1).note, /didn't analyse PR #\d+\. Its Free plan/);

  const row = new RegExp(`PR \\[#5\\]\\(\\S+\\): Add a cart \\| dev \\| 2 \\| \\[#${forPull.number}\\]\\(\\S+\\) \\| needs you \\|`);
  const omega = latest("omega-reports", "report.md");
  assert.match(omega, row);
  assert.match(omega, /It checked PR #5 by dev\./);
  assert.match(omega, /Checked PR #5 by dev \(2 problems\)/);
  assert.match(omega, new RegExp(`PR #${forPull.number} fixes PR #5 by dev: needs you\\.`));
  const summary = latest("runs", "summary.md");
  assert.match(summary, row);
  assert.match(summary, new RegExp(`Review 1 pull request with fixes\\n\\n- \\[ \\] PR #${forPull.number}, 2 fixes for PR #5 by dev`));
  const report = readFileSync(join(dir, "reports", "pr-5.md"), "utf8");
  assert.match(report, /\*\*Author:\*\* dev/);
  assert.match(report, new RegExp(`- PR #${forPull.number}, \\S+: 2 fixes, merging into \`cart\`\\. Status: needs you\\.`));
  assert.doesNotMatch(readFileSync(join(dir, "reports", "main.md"), "utf8"), /First|Second/);
});

test("later nights don't check the crew's own PRs, open more, or keep bugs of a closed PR", async (t) => {
  const { store, state, night } = setUp(t);
  await night();
  state.issues = [];
  state.now = "2026-03-02T12:00:00Z";
  await night();
  assert.deepEqual([state.opened.length, state.fixes, state.reviews], [2, 4, 1]);

  state.original.state = "closed";
  state.now = "2026-03-03T12:00:00Z";
  await night();
  assert.deepEqual(store.list().filter(({ source_pr: pr }) => pr === 5).map(({ status }) => status), ["dropped", "dropped"]);
  assert.equal(state.opened.length, 2);
});

test("a branch name alone doesn't make a fork's PR the crew's", (t) => {
  const store = tempStore(t);
  const pull = (name, ref) => ({ head: { ref, repo: name && { full_name: name } } });
  assert.equal(isCrewPull(pull("o/r", "nightshift/main-1"), "o/r", store), true);
  assert.equal(isCrewPull(pull("x/r", "nightshift/main-1"), "o/r", store), false);
  assert.equal(isCrewPull(pull(null, "nightshift/main-1"), "o/r", store), false);
  assert.equal(isCrewPull(pull("o/r", "cart"), "o/r", store), false);
});

test("fixes from before branches were shared keep their own branch and PR", (t) => {
  const path = join(tempDir(t), "findings.sqlite");
  const before = new FindingsStore(path);
  const { id } = pendingFinding(before);
  before.savePullRequest(id, { number: 9, described: 1 });
  before.close();
  const db = new DatabaseSync(path);
  db.exec("DROP TABLE fix_branches; ALTER TABLE findings DROP COLUMN source_pr;");
  db.close();

  const after = new FindingsStore(path);
  try {
    const row = after.fixBranch(id);
    assert.deepEqual([row.source_pr, row.pr_number, row.head_sha], [null, 9, "a".repeat(40)]);
    assert.deepEqual(after.members(id).map(({ status }) => status), ["pending_gate"]);
  } finally {
    after.close();
  }
});
