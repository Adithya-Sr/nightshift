import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { createScanner } from "../src/agents/scanner.js";
import { loadConfig } from "../src/config.js";
import { GitRepo } from "../src/git.js";
import { GitHubClient } from "../src/github.js";
import { htmlToMarkdown, renderReport, snippet } from "../src/markdown.js";
import { runAlone } from "../src/omega.js";
import { reportPullRequests } from "../src/pr-reports.js";
import { SonarClient } from "../src/sonar.js";
import { REVIEW_SCHEMA } from "../src/prompts.js";
import { parseAnswer, reviewArgs } from "../src/tirion.js";
import { createRepo, git, tempDir, tempStore } from "./helpers.js";

const BUG = {
  knownId: "",
  title: "Total ignores quantity",
  kind: "Bug",
  severity: "CRITICAL",
  file: "cart.js",
  line: 2,
  problem: "It adds `price` once.",
  trigger: "Order two of one item.",
  impact: "Customers are undercharged.",
  fix: "Multiply by quantity.\n\n```js\nsum += item.price * item.quantity;\n```"
};

/** A repository whose origin has PR #1, as GitHub keeps it, plus Sonar and GitHub served over HTTP. */
async function setUp(t) {
  const dir = tempDir(t);
  const { origin, repoPath } = createRepo(dir, { "cart.js": "let sum = 0;\n" });
  const baseSha = git(repoPath, "rev-parse", "HEAD");
  const pushPull = (number, contents) => {
    git(repoPath, "checkout", "--quiet", "--detach", baseSha);
    writeFileSync(join(repoPath, "cart.js"), contents);
    git(repoPath, "commit", "--quiet", "-am", "Change the cart");
    const sha = git(repoPath, "rev-parse", "HEAD");
    git(repoPath, "push", "--quiet", "--force", "origin", `${sha}:refs/pull/${number}/head`);
    git(repoPath, "checkout", "--quiet", "main");
    return sha;
  };
  const pull = (number, sha, more = {}) => ({
    number,
    title: "Add cart total",
    body: "Adds it up",
    state: "open",
    merged_at: null,
    updated_at: new Date().toISOString(),
    html_url: `https://github.com/o/r/pull/${number}`,
    user: { login: "dev" },
    head: { ref: "cart", sha, repo: { full_name: "o/r" } },
    base: { ref: "main", sha: baseSha },
    ...more
  });
  const state = { pulls: [], analyses: [], issues: [], hotspots: [], rulesAsked: 0, sonarDown: false };
  const routes = {
    "/gh/repos/o/r/pulls": (query) => state.pulls.filter((item) => item.state === query.get("state")),
    "/sonar/api/project_pull_requests/list": () => ({ pullRequests: state.analyses }),
    "/sonar/api/issues/search": () => ({ issues: state.issues, paging: { total: state.issues.length } }),
    "/sonar/api/hotspots/search": () => ({ hotspots: state.hotspots, paging: { total: state.hotspots.length } }),
    "/sonar/api/hotspots/show": () => ({ rule: { key: "js:S2077", riskDescription: "<p>Risky <code>SQL</code></p>", fixRecommendations: "<p>Use parameters</p>" } }),
    "/sonar/api/rules/show": (query) => {
      state.rulesAsked += 1;
      return query.get("key") === "external:x" ? undefined : { rule: { name: "Close resources", descriptionSections: [{ key: "root_cause", content: "<p>It leaks.</p>" }] } };
    }
  };
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://x");
    const body = state.sonarDown && url.pathname.startsWith("/sonar") ? undefined : routes[url.pathname]?.(url.searchParams);
    if (body === undefined) response.writeHead(404).end("no");
    else response.end(JSON.stringify(body));
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const config = loadConfig({
    NIGHTSHIFT_HOME: dir,
    TARGET_REPO_PATH: repoPath,
    CODE_REVIEW_RUNS: "0",
    GITHUB_REPOSITORY: "o/r",
    GITHUB_TOKEN: "t",
    GITHUB_API_URL: `${url}/gh`,
    SONAR_HOST_URL: `${url}/sonar`,
    SONAR_TOKEN: "t",
    SONAR_PROJECT_KEY: "p"
  });
  const reviews = [];
  const ctx = {
    config,
    store: tempStore(t),
    sonar: new SonarClient(config.sonar),
    github: new GitHubClient(config.github),
    git: new GitRepo(config),
    tirionReview: async (prompt, schema, cwd) => {
      const diff = readdirSync(cwd).find((name) => name.endsWith(".diff"));
      reviews.push({ prompt, code: readFileSync(join(cwd, "cart.js"), "utf8"), diff: readFileSync(join(cwd, diff), "utf8"), named: prompt.includes(diff) });
      return { summary: "Adds a cart total.", bugs: [BUG] };
    },
    log: () => {}
  };
  const report = (number) => readFileSync(join(dir, "reports", `pr-${number}.md`), "utf8");
  const hasReport = (number) => existsSync(join(dir, "reports", `pr-${number}.md`));
  return { ctx, dir, origin, repoPath, pull, pushPull, report, hasReport, reviews, state };
}

const CODE = "let sum = 0;\nfor (const item of items) sum += item.price;\n";
const analysis = (number, sha) => ({ key: String(number), commit: { sha } });
const sonarIssue = (more) => ({ key: "I1", rule: "js:S2095", organization: "org", severity: "MAJOR", type: "BUG", message: "Close this", component: "p:cart.js", line: 1, textRange: { startLine: 1, endLine: 1 }, ...more });

test("a report lists Sonar's and Tirion's bugs in detail, worst kind first", async (t) => {
  const { ctx, dir, origin, pull, pushPull, report, repoPath, reviews, state } = await setUp(t);
  const sha = pushPull(1, CODE);
  state.pulls = [pull(1, sha)];
  state.analyses = [analysis(1, sha)];
  state.issues = [sonarIssue(), sonarIssue({ key: "I2", type: "VULNERABILITY", message: "Injection" }), sonarIssue({ key: "I3", rule: "external:x", type: "CODE_SMELL", message: "Untidy" })];
  state.hotspots = [{ key: "H1", component: "p:cart.js", line: 2, message: "Check this query", vulnerabilityProbability: "HIGH", ruleKey: "js:S2077" }];
  const branches = () => [git(repoPath, "for-each-ref", "refs/heads"), git(origin, "for-each-ref")];
  const before = branches();

  assert.deepEqual(await reportPullRequests(ctx), { errors: [] });
  const text = report(1);
  assert.deepEqual([...text.matchAll(/^### (\d.*)$/gm)].map(([, heading]) => heading), [
    "1. Injection",
    "2. Check this query",
    "3. Total ignores quantity",
    "4. Close this",
    "5. Untidy"
  ]);
  assert.match(text, /5 problems found: vulnerability 1, security hotspot 1, bug 2, code smell 1\./);
  for (const part of [BUG.trigger, BUG.impact, "It leaks.", "Risky `SQL`", "Use parameters", "Adds a cart total.", ">     2 | for (const item of items)", sha]) {
    assert.ok(text.includes(part), part);
  }
  assert.doesNotMatch(text, /incomplete/);
  assert.equal(text.split("It leaks.").length, 2, "a rule that two issues break is explained once");
  assert.equal(text.split("rule [`js:S2095`](#rule-jss2095), Close resources").length, 3, "and linked from both");
  assert.match(text, /## What was checked[\s\S]*\n## Rules\n[\s\S]*\n### Rule js:S2095\n\n\*\*Close resources\*\*\n\n#### Why it matters\n\nIt leaks\./);
  assert.match(text, /rule `external:x`\n/, "a rule without guidance has nothing to link to");

  assert.equal(reviews.length, 1);
  assert.deepEqual([reviews[0].code.replaceAll("\r\n", "\n"), reviews[0].named], [CODE, true]);
  assert.match(reviews[0].diff, /\+for \(const item of items\)/);
  assert.equal(state.rulesAsked, 2, "each rule is asked for once");
  assert.deepEqual(branches(), before);
  assert.deepEqual(readdirSync(join(dir, ".nightshift", "worktrees")), []);
});

test("Tirion reviews a commit once, and again after a push", async (t) => {
  const { ctx, pull, pushPull, report, reviews, state } = await setUp(t);
  const first = pushPull(1, CODE);
  state.pulls = [pull(1, first)];
  state.analyses = [analysis(1, first)];
  await reportPullRequests(ctx);
  await reportPullRequests(ctx);
  assert.equal(reviews.length, 1);
  assert.match(report(1), /Total ignores quantity/, "the saved review is still in the report");

  const second = pushPull(1, `${CODE}sum += 1;\n`);
  state.pulls = [pull(1, second)];
  assert.deepEqual(await reportPullRequests(ctx), { errors: [] });
  assert.equal(reviews.length, 2);
  assert.match(report(1), /only analysed an older commit/);
});

test("a check that fails or hasn't run never looks like a clean PR, and is tried again", async (t) => {
  const { ctx, pull, pushPull, report, state } = await setUp(t);
  const sha = pushPull(1, CODE);
  state.pulls = [pull(1, sha)];
  const review = ctx.tirionReview;
  ctx.tirionReview = async () => {
    throw new Error("Tirion exited with code 1");
  };
  assert.deepEqual(await reportPullRequests(ctx), { errors: ["PR #1, Tirion: Tirion exited with code 1"] });
  assert.match(report(1), /This report is incomplete.*hasn't analysed this pull request yet.*Tirion: failed/);
  assert.doesNotMatch(report(1), /No bugs were found/);

  state.sonarDown = true;
  ctx.tirionReview = review;
  const { errors } = await reportPullRequests(ctx);
  assert.match(errors[0], /^PR #1, SonarQube Cloud: .*404/);
  assert.match(report(1), /Total ignores quantity/);

  state.sonarDown = false;
  state.analyses = [analysis(1, sha)];
  ctx.store.saveReview(1, sha, { summary: "", bugs: [] });
  assert.deepEqual(await reportPullRequests(ctx), { errors: [] });
  assert.match(report(1), /No bugs were found/);
});

test("a PR closed since the last run is reported, and old ones aren't", async (t) => {
  const { ctx, hasReport, pull, pushPull, report, state } = await setUp(t);
  const sha = pushPull(1, CODE);
  pushPull(2, CODE);
  const closed = { state: "closed", merged_at: "2026-01-01T00:00:00Z" };
  state.pulls = [pull(1, sha, closed), pull(2, sha, { ...closed, updated_at: "2026-01-01T00:00:00Z" })];
  await reportPullRequests(ctx);
  assert.equal(hasReport(1), false, "the first run covers open PRs only");

  state.pulls[0].updated_at = new Date(Date.now() + 1000).toISOString();
  assert.deepEqual(await reportPullRequests(ctx), { errors: [] });
  assert.match(report(1), /\*\*State:\*\* merged/);
  assert.equal(hasReport(2), false);
});

test("one PR that can't be fetched doesn't stop the next", async (t) => {
  const { ctx, hasReport, pull, pushPull, state } = await setUp(t);
  const sha = pushPull(2, CODE);
  state.pulls = [pull(1, sha), pull(2, sha)];
  const { errors } = await reportPullRequests(ctx);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^PR #1: git fetch failed/);
  assert.equal(hasReport(2), true);
});

test("the Scanner writes the reports and hands their bugs to the Fixer", async (t) => {
  const { ctx, hasReport, pull, pushPull, state } = await setUp(t);
  state.pulls = [pull(1, pushPull(1, CODE))];
  ctx.config = { ...ctx.config, tests: { ...ctx.config.tests, command: "node -e \"require('fs').writeFileSync(process.argv[1], '<testcase name=\\'ok\\'/>')\" {report}", runs: 1 } };
  const { errors, handoff } = await runAlone(createScanner(ctx));
  assert.deepEqual([errors, handoff.toAgentId], [[], "fixer"]);
  assert.equal(hasReport(1), true);
  assert.deepEqual(ctx.store.list().map(({ type, source_pr: pr, status }) => [type, pr, status]), [["code_bug", 1, "new"]]);
});

test("only configured Sonar types become findings, and bugs that leave the PR are dropped", async (t) => {
  const { ctx, pull, pushPull, state, reviews } = await setUp(t);
  const first = pushPull(1, CODE);
  state.pulls = [pull(1, first)];
  state.analyses = [analysis(1, first)];
  state.issues = [sonarIssue({ type: "CODE_SMELL" }), sonarIssue({ key: "I2", type: "VULNERABILITY" })];
  await reportPullRequests(ctx);
  const statuses = () => Object.fromEntries(ctx.store.list().map(({ type, status }) => [type, status]));
  assert.deepEqual(statuses(), { cve: "new", code_bug: "new" });
  const known = ctx.store.list().find(({ type }) => type === "code_bug").id;

  const second = pushPull(1, `${CODE}sum += 1;\n`);
  state.pulls = [pull(1, second)];
  state.analyses = [analysis(1, second)];
  state.issues = [];
  const review = ctx.tirionReview;
  ctx.tirionReview = async (...args) => {
    await review(...args);
    return { summary: "s", bugs: [{ ...BUG, knownId: known, title: "Reworded" }] };
  };
  await reportPullRequests(ctx);
  assert.ok(reviews[1].prompt.includes(known));
  assert.deepEqual(statuses(), { cve: "dropped", code_bug: "new" }, "a reworded bug is still the same one");

  state.pulls = [];
  await reportPullRequests(ctx);
  assert.deepEqual(statuses(), { cve: "dropped", code_bug: "dropped" });
});

test("a PR from a fork is reported, but its bugs aren't fixed", async (t) => {
  const { ctx, pull, pushPull, report, state } = await setUp(t);
  const sha = pushPull(1, CODE);
  state.pulls = [pull(1, sha, { head: { ref: "cart", sha, repo: { full_name: "stranger/r" } } })];
  await reportPullRequests(ctx);
  assert.match(report(1), /It comes from a fork[\s\S]*Total ignores quantity/);
  assert.equal(ctx.store.list().length, 0);
});

test("GitHub's list of PRs is read to the last page", async () => {
  const client = new GitHubClient({ url: "http://x", token: "t", repository: "o/r" });
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    return new Response(JSON.stringify(Array.from({ length: page < 3 ? 100 : 5 }, (_, index) => ({ number: page * 1000 + index }))));
  };
  try {
    assert.equal((await client.pullRequestsToReport()).length, 205);
  } finally {
    globalThis.fetch = original;
  }
});

test("a review can only read, whatever access fixes have", () => {
  const args = reviewArgs({ timeoutSeconds: 60, access: "full", allowNetwork: "example.com" }, "look");
  assert.equal(args[args.indexOf("--mode") + 1], "ask");
  assert.equal(args[args.indexOf("--access") + 1], "workspace");
  assert.deepEqual(args.filter((_, index) => args[index - 1] === "--allow-tool"), ["read_slice", "grep", "glob", "list_dir"]);
  assert.equal(args.some((arg) => arg.startsWith("--allow-network")), false);
  assert.deepEqual(args.slice(-2), ["--prompt", "look"]);
});

test("a review's answer is read with or without text around it, and refused in the wrong shape", () => {
  const review = { summary: "s", bugs: [BUG] };
  for (const text of [JSON.stringify(review), `Here it is:\n\`\`\`json\n${JSON.stringify(review, null, 2)}\n\`\`\`\n`]) {
    assert.deepEqual(parseAnswer(text, REVIEW_SCHEMA), review);
  }
  for (const text of ["", "I found no bugs.", "{ \"bugs\": ["]) assert.throws(() => parseAnswer(text, REVIEW_SCHEMA), /didn't answer with JSON/);
  for (const [wrong, reason] of [
    [{ summary: "s" }, /answer\.bugs isn't a list/],
    [{ summary: "s", bugs: [{ ...BUG, severity: "HUGE" }] }, /bugs\[0\]\.severity isn't one of/],
    [{ summary: "s", bugs: [{ ...BUG, line: "2" }] }, /bugs\[0\]\.line isn't a whole number/]
  ]) {
    assert.throws(() => parseAnswer(JSON.stringify(wrong), REVIEW_SCHEMA), reason);
  }
});

test("Sonar's HTML becomes Markdown", () => {
  const html = "<h2>Why</h2>\n<p>Use <code>a &lt; b</code>.</p>\n<ul>\n  <li> one </li>\n  <li><p>two</p></li>\n</ul>\n<pre data-x=\"1\">\nif (a &amp;&amp; b) {\n\n  go();\n}\n</pre>";
  assert.equal(htmlToMarkdown(html), "**Why**\n\nUse `a < b`.\n\n- one\n- two\n\n```\nif (a && b) {\n\n  go();\n}\n```");
});

test("text from a PR can't add links, images, table cells or headings to a report", () => {
  const text = renderReport({
    pull: { number: 1, title: "x\n# Fake ![a](http://e) <img src=e> | y", state: "open", html_url: "u", head: { ref: "h", sha: "s" }, base: { ref: "b" } },
    repository: "o/r",
    checks: [],
    problems: [{ kind: "Bug", severity: "MAJOR", title: "a | b", source: "Tirion", sections: [] }],
    at: "now"
  });
  assert.match(text, /^# Bugs in pull request #1: x # Fake !\\\[a\]\(http:\/\/e\) \\<img src=e> \\\| y$/m);
  assert.match(text, /\| a \\\| b \|/);
});

test("a snippet marks the problem's lines and skips lines that don't exist", () => {
  const lines = ["one", "two", "```", "four", "five", "six"];
  assert.equal(snippet(lines, "a/b.js", 2, 3), "````js\n      1 | one\n>     2 | two\n>     3 | ```\n      4 | four\n      5 | five\n      6 | six\n````");
  assert.equal(snippet(lines, "b.js", 99), undefined);
  assert.equal(snippet(undefined, "b.js", 1), undefined);
});
