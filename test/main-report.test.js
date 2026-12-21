import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createScanner } from "../src/agents/scanner.js";
import { toBatches } from "../src/code-review.js";
import { loadConfig } from "../src/config.js";
import { GitRepo } from "../src/git.js";
import { writeMainReport } from "../src/main-report.js";
import { runAlone } from "../src/omega.js";
import { FindingsStore } from "../src/store.js";
import { createRepo, cve, git, pendingFinding, tempDir, tempStore } from "./helpers.js";

const bug = (more = {}) => ({
  knownId: "",
  title: "Total ignores quantity",
  kind: "Bug",
  severity: "CRITICAL",
  file: "cart.js",
  line: 1,
  problem: "It adds the price once.",
  trigger: "Order two of one item.",
  impact: "Customers are undercharged.",
  fix: "Multiply by quantity.",
  ...more
});

/** A Scanner on a real repository. `answer` replaces Tirion: it gets the list file and returns the bugs. */
function setUp(t, { files = { "cart.js": "sum += item.price;\n", "login.js": "ok();\n", "notes.txt": "x\n" }, env = {} } = {}) {
  const dir = tempDir(t);
  const { repoPath } = createRepo(dir, { "report.cjs": `require("node:fs").writeFileSync(process.argv[2], '<testcase name="ok"/>');`, ...files });
  const config = loadConfig({
    NIGHTSHIFT_HOME: dir,
    TARGET_REPO_PATH: repoPath,
    SONAR_TOKEN: "t",
    SONAR_PROJECT_KEY: "p",
    TEST_COMMAND: "node report.cjs {report}",
    ...env
  });
  const state = { issues: [], hotspots: [], answer: () => [], lists: [] };
  const store = tempStore(t);
  const ctx = {
    config: { ...config, tests: { ...config.tests, runs: 1 } },
    store,
    git: new GitRepo(config),
    sonar: {
      openIssues: async () => state.issues,
      openHotspots: async () => state.hotspots,
      rule: async () => ({ name: "Queries should be safe" }),
      pageFor: (kind, key) => `https://sonar/${kind}/${key}`
    },
    tirionReview: async (prompt, schema, cwd) => {
      const name = readdirSync(cwd).find((entry) => entry.startsWith("nightshift-"));
      assert.ok(prompt.includes(name));
      const list = JSON.parse(readFileSync(join(cwd, name), "utf8"));
      state.lists.push(list);
      return { bugs: await state.answer(list) };
    },
    log: () => {}
  };
  const scan = async () => {
    const { errors } = await runAlone(createScanner(ctx));
    writeMainReport(ctx);
    return errors;
  };
  const push = (name, contents) => {
    writeFileSync(join(repoPath, name), contents);
    git(repoPath, "add", "-A");
    git(repoPath, "commit", "--quiet", "-m", "Change");
    git(repoPath, "push", "--quiet", "origin", "main");
  };
  return { dir, repoPath, state, store, ctx, scan, push, report: () => readFileSync(join(dir, "reports", "main.md"), "utf8") };
}

test("one report covers Sonar's issues and hotspots and Tirion's bugs in the whole base branch", async (t) => {
  const { dir, repoPath, state, store, scan, report } = setUp(t);
  state.issues = [{ key: "I1", rule: "js:S1", type: "VULNERABILITY", severity: "MAJOR", message: "SQL injection", component: "p:cart.js", line: 1 }];
  state.hotspots = [{ key: "H1", ruleKey: "js:S2", vulnerabilityProbability: "HIGH", message: "Is this hash safe?", component: "p:login.js", line: 1, rule: { riskDescription: "<p>Weak hashes break.</p>" } }];
  state.answer = () => [bug(), bug({ file: "elsewhere.js" })];
  assert.deepEqual(await scan(), []);

  assert.deepEqual(store.list().map(({ type }) => type).sort(), ["code_bug", "cve", "hotspot"], "a bug outside the batch is ignored");
  assert.deepEqual(state.lists[0].files, ["cart.js", "login.js", "report.cjs"]);
  assert.deepEqual(state.lists[0].reportedByOtherTools.map(({ message }) => message).sort(), ["Is this hash safe?", "SQL injection"]);
  const text = report();
  assert.deepEqual([...text.matchAll(/^### (\d.*)$/gm)].map(([, heading]) => heading), ["1. SQL injection", "2. Is this hash safe?", "3. Total ignores quantity"]);
  for (const part of ["# Bugs in main", "Queries should be safe", "Weak hashes break.", "Order two of one item.", ">     1 | sum += item.price;", "https://sonar/issues/I1", "has reviewed 3 of 3 source files"]) {
    assert.ok(text.includes(part), part);
  }
  assert.doesNotMatch(text, /incomplete/, "a port scan that is turned off isn't a failure");
  assert.deepEqual(readdirSync(join(dir, "reports")), ["main.md"]);
  assert.deepEqual(readdirSync(join(dir, ".nightshift", "worktrees")), []);
  assert.equal(git(repoPath, "status", "--porcelain"), "");
});

test("only changed files are reviewed again, and a known bug isn't stored twice", async (t) => {
  const { state, store, scan, push, report } = setUp(t);
  state.answer = () => [bug()];
  await scan();
  await scan();
  assert.equal(state.lists.length, 1);
  const [{ id }] = store.list();

  push("cart.js", "// moved\nsum += item.price;\n");
  state.answer = ({ knownBugs }) => [bug({ knownId: knownBugs[0].knownId, title: "Reworded", line: 2 })];
  await scan();
  assert.deepEqual(state.lists[1].files, ["cart.js"]);
  assert.deepEqual(state.lists[1].knownBugs, [{ knownId: id, file: "cart.js", line: 1, title: "Total ignores quantity" }]);
  assert.equal(store.list().length, 1);
  assert.match(report(), /`cart\.js:2`/);

  push("cart.js", "sum += item.price * item.quantity;\n");
  state.answer = () => [];
  await scan();
  assert.match(report(), /The checks that finished found no open bugs/);
  assert.match(report(), /## Fixed or no longer found[\s\S]*Reworded.*No longer found/);
});

test("bugs in a deleted file and issues Sonar closed are no longer open", async (t) => {
  const { repoPath, state, scan, report } = setUp(t);
  state.issues = [{ key: "I1", rule: "js:S1", type: "BUG", severity: "MAJOR", message: "Sonar bug", component: "p:login.js", line: 1 }];
  state.answer = () => [bug()];
  await scan();
  assert.match(report(), /2 problems found/);
  git(repoPath, "rm", "--quiet", "cart.js");
  git(repoPath, "commit", "--quiet", "-m", "Remove");
  git(repoPath, "push", "--quiet", "origin", "main");
  state.issues = [];
  await scan();
  assert.equal([...report().matchAll(/No longer found/g)].length, 2);
  assert.equal(state.lists.length, 1);
});

test("the run limit spreads a large codebase over several scans", async (t) => {
  const large = `${"x".repeat(50_000)}\n`;
  const { state, scan, report } = setUp(t, { files: { "a.js": `a${large}`, "b.js": `b${large}`, "c.js": `c${large}` }, env: { CODE_REVIEW_RUNS: "1" } });
  assert.deepEqual(await scan(), []);
  assert.match(report(), /This report is incomplete.*has reviewed 1 of 4 source files/);
  await scan();
  await scan();
  assert.deepEqual(state.lists.map(({ files }) => files[0]), ["a.js", "b.js", "c.js"]);
  assert.doesNotMatch(report(), /incomplete/);
});

test("a failed review is reported, stops after two in a row, and is tried again", async (t) => {
  const large = `${"x".repeat(50_000)}\n`;
  const { state, scan, report } = setUp(t, { files: { "a.js": `a${large}`, "b.js": `b${large}`, "c.js": `c${large}` } });
  state.answer = async () => {
    throw new Error("not signed in");
  };
  const errors = await scan();
  assert.equal(state.lists.length, 2);
  assert.match(errors[0], /^review_codebase: a\.js .*not signed in/);
  assert.match(report(), /This report is incomplete.*not signed in/);
  state.answer = () => [];
  assert.deepEqual(await scan(), []);
  assert.equal(state.lists.length, 5);
});

test("CODE_REVIEW_RUNS=0 turns the review off", async (t) => {
  const { state, scan, report } = setUp(t, { env: { CODE_REVIEW_RUNS: "0" } });
  assert.deepEqual(await scan(), []);
  assert.equal(state.lists.length, 0);
  assert.match(report(), /skipped, because CODE_REVIEW_RUNS is 0/);
  assert.throws(() => loadConfig({ CODE_REVIEW_RUNS: "-1" }), /CODE_REVIEW_RUNS/);
});

test("the report follows a finding from a fix to its merge, and says so if it comes back", (t) => {
  const dir = tempDir(t);
  let second = 0;
  const store = tempStore(t, { clock: () => new Date(Date.UTC(2026, 0, 1, 0, 0, (second += 1))).toISOString() });
  const ctx = { config: loadConfig({ NIGHTSHIFT_HOME: dir }), store };
  const report = () => readFileSync(join(dir, "reports", "main.md"), "utf8");
  writeMainReport(ctx);
  assert.equal(existsSync(join(dir, "reports")), false, "nothing to say before the first scan");

  store.startScan();
  store.finishScan();
  const pending = store.update(pendingFinding(store).id, { pr_number: 7 });
  writeMainReport(ctx);
  assert.match(report(), /\*\*Status:\*\* Fixed in PR #7, waiting for the quality gate/);
  store.transition(pending, "done");
  writeMainReport(ctx);
  assert.match(report(), /SQL injection.*Fixed, PR #7 merged/);
  store.saveDocs("cve", [{ id: pending.id, doc: { kind: "Bug", title: "SQL injection", source: "SonarQube Cloud", sections: [] } }]);
  writeMainReport(ctx);
  assert.match(report(), /A fix was merged in PR #7, but the latest scan still finds it/);
});

test("batches respect the size and file limits", () => {
  const files = Array.from({ length: 30 }, (_, index) => ({ path: `f${String(index).padStart(2, "0")}`, size: 1 }));
  assert.deepEqual(toBatches(files).map(({ length }) => length), [25, 5]);
  assert.deepEqual(toBatches([{ path: "b", size: 70_000 }, { path: "a", size: 70_000 }]).map(([{ path }]) => path), ["a", "b"]);
  assert.deepEqual(toBatches([]), []);
});

test("a store from before the new finding types keeps its findings and their history", (t) => {
  const path = join(tempDir(t), "findings.sqlite");
  const before = new FindingsStore(path);
  const pending = pendingFinding(before);
  before.savePoll(pending, "WAITING");
  before.close();
  const db = new DatabaseSync(path);
  const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'findings'").get();
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec(sql.replace(/CREATE TABLE "?findings"?/, "CREATE TABLE old").replace(", 'hotspot', 'code_bug'", ""));
  db.exec("INSERT INTO old SELECT * FROM findings; DROP TABLE findings; ALTER TABLE old RENAME TO findings;");
  assert.throws(() => db.exec("UPDATE findings SET type = 'hotspot'"), /CHECK/);
  db.close();

  const after = new FindingsStore(path);
  try {
    assert.deepEqual(after.get(pending.id), pending);
    assert.equal(after.transitions(pending.id).length, 3);
    assert.equal(after.getPoll(pending).last_result, "WAITING");
    assert.equal(after.addFinding({ ...cve, type: "hotspot" }).created, true);
    after.transition(pending, "done");
  } finally {
    after.close();
  }
});
