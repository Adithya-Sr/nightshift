import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SqliteDurableRunStore } from "@future-agi/omega-core";
import { Lessons } from "../src/lessons.js";
import { reportFolder } from "../src/omega-report.js";
import { FindingsStore } from "../src/store.js";
import { GIT_ENV, createRepo, git, tempDir } from "./helpers.js";

const CHILD = fileURLToPath(new URL("./crash-child.js", import.meta.url));
// With proof.txt, it also reports the proof test, which passes only once app.js is fixed.
const REPORT = `
  const fs = require("node:fs");
  const fixed = fs.readFileSync("app.js", "utf8").startsWith("fixed");
  const proof = fs.existsSync("proof.txt") ? '<testcase name="nightshift: reproduces">' + (fixed ? "" : "<failure/>") + "</testcase>" : "";
  fs.writeFileSync(process.argv[2], '<testsuite name="s"><testcase name="ok"/>' + proof + "</testsuite>");
`;

/** Sonar and GitHub over HTTP, backed by a real bare repository. The first commit fails its gate, later ones pass. */
async function startServices(t, origin) {
  const pulls = [];
  const gated = [];
  const counts = { created: 0, merged: 0 };
  const headOf = (pull) => pull.mergedSha ?? git(origin, "rev-parse", pull.branch);
  const view = (pull) => ({
    number: pull.number,
    state: pull.mergedSha ? "closed" : "open",
    merged: Boolean(pull.mergedSha),
    mergeable_state: "clean",
    head: { sha: headOf(pull) }
  });
  const gate = (sha) => {
    if (!gated.includes(sha)) gated.push(sha);
    return gated.indexOf(sha) === 0 ? "ERROR" : "OK";
  };
  const routes = [
    ["GET", /^\/sonar\/api\/issues\/search$/, (_, query) => {
      const issues = query.has("pullRequest") ? [] : [{ key: "I1", rule: "r", severity: "MAJOR", message: "m", component: "p:app.js" }];
      return { issues, paging: { total: issues.length } };
    }],
    ["GET", /^\/sonar\/api\/hotspots\/search$/, () => ({ hotspots: [], paging: { total: 0 } })],
    ["GET", /^\/sonar\/api\/rules\/show$/, () => ({ rule: { name: "Rule" } })],
    ["GET", /^\/sonar\/api\/project_pull_requests\/list$/, () => ({
      pullRequests: pulls.map((pull) => ({ key: String(pull.number), commit: { sha: headOf(pull) }, status: { qualityGateStatus: gate(headOf(pull)) } }))
    })],
    ["GET", /^\/sonar\/api\/qualitygates\/project_status$/, () => ({
      projectStatus: { conditions: [{ status: "ERROR", metricKey: "new_coverage", comparator: "LT", errorThreshold: "80", actualValue: "10" }] }
    })],
    ["GET", /^\/gh\/repos\/o\/r\/pulls$/, (_, query) => pulls.filter(({ branch }) => `o:${branch}` === query.get("head")).map(view)],
    ["POST", /^\/gh\/repos\/o\/r\/pulls$/, (_, __, body) => {
      counts.created += 1;
      pulls.push({ number: pulls.length + 1, branch: body.head });
      return view(pulls.at(-1));
    }],
    ["PATCH", /^\/gh\/repos\/o\/r\/pulls\/(\d+)$/, ([, number]) => view(pulls[number - 1])],
    ["GET", /^\/gh\/repos\/o\/r\/pulls\/(\d+)$/, ([, number]) => view(pulls[number - 1])],
    ["PUT", /^\/gh\/repos\/o\/r\/pulls\/(\d+)\/merge$/, ([, number], _, { sha }) => {
      const pull = pulls[number - 1];
      assert.equal(sha, headOf(pull));
      assert.equal(gate(sha), "OK", "merged without a PASS");
      git(origin, "update-ref", "refs/heads/main", sha);
      pull.mergedSha = sha;
      counts.merged += 1;
      return { merged: true };
    }]
  ];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const url = new URL(request.url, "http://x");
    try {
      const [, pattern, handle] = routes.find(([method, path]) => method === request.method && path.test(url.pathname));
      response.end(JSON.stringify(handle(pattern.exec(url.pathname), url.searchParams, body && JSON.parse(body))));
    } catch (error) {
      response.writeHead(400).end(error.message);
    }
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  return { counts, url: `http://127.0.0.1:${server.address().port}` };
}

function runChild(env) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [CHILD], { env: { ...process.env, ...GIT_ENV, ...env }, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.once("close", (code) => done({ code, stderr }));
  });
}

/** Kills one crew after its Nth side effect, restarts it, and checks the night still ends correctly. */
async function crashAndResume(t, killAfter) {
  const dir = tempDir(t);
  const { origin, repoPath } = createRepo(dir, { "app.js": "old\n", "report.cjs": REPORT });
  const { counts, url } = await startServices(t, origin);
  const env = {
    NIGHTSHIFT_HOME: dir,
    TARGET_REPO_PATH: repoPath,
    TEST_COMMAND: "node report.cjs {report}",
    SONAR_HOST_URL: `${url}/sonar`,
    SONAR_TOKEN: "t",
    SONAR_PROJECT_KEY: "p",
    SCAN_TARGET_HOST: "",
    GITHUB_API_URL: `${url}/gh`,
    GITHUB_TOKEN: "t",
    GITHUB_REPOSITORY: "o/r",
    GATE_WAIT_MINUTES: "0.2"
  };
  const killed = await runChild({ ...env, KILL_AFTER: String(killAfter) });
  const marker = join(dir, ".nightshift", "killed-after");
  const killedAfter = existsSync(marker) ? readFileSync(marker, "utf8") : undefined;
  // Past the last side effect there is nothing left to kill, so the first run must have succeeded.
  if (killedAfter === undefined) assert.equal(killed.code, 0, killed.stderr);

  const resumed = await runChild(env);
  const where = `killed after #${killAfter} ${killedAfter}`;
  assert.equal(resumed.code, 0, `${where}: ${resumed.stderr}`);

  const store = new FindingsStore(join(dir, ".nightshift", "findings.sqlite"));
  const findings = store.list();
  const history = store.transitions(findings[0].id);
  store.close();
  assert.equal(findings.length, 1, where);
  assert.deepEqual(findings[0].proof, { status: "proven", text: "reproduced on main: failed as expected; on the fix: passed" }, where);
  assert.deepEqual(
    history.map(({ to_status: status, attempt }) => `${status} ${attempt}`),
    ["new 0", "in_progress 1", "pending_gate 1", "retry 1", "in_progress 2", "pending_gate 2", "done 2"],
    where
  );
  assert.deepEqual(counts, { created: 1, merged: 1 }, where);
  // Tirion repeats only when the kill came after it ran and before the branch moved to its work.
  const tirionRuns = readFileSync(join(dir, ".nightshift", "tirion-runs"), "utf8").length;
  const beforeBranchMoved = ["tirion", "verify"].includes(killedAfter) || Boolean(killedAfter?.endsWith("@verify"));
  assert.equal(tirionRuns, beforeBranchMoved ? 3 : 2, where);
  const log = readFileSync(join(dir, "runs", "history", `${findings[0].id}.log`), "utf8").trim().split("\n");
  assert.equal(log.length, history.length, where);
  assert.deepEqual(readdirSync(join(dir, ".nightshift", "worktrees")), [], where);
  assert.match(readFileSync(join(dir, "reports", "main.md"), "utf8"), /PR #1/, where);

  // However it was cut off, the interrupted night is one unbroken chain with no agent run twice.
  const runStore = await SqliteDurableRunStore.open(join(dir, ".nightshift", "omega-runs.sqlite"));
  const runs = await runStore.list();
  runStore.close();
  assert.deepEqual(
    runs.filter(({ metadata }) => metadata.night === runs[0].metadata.night).map(({ agent, status }) => `${agent.id} ${status}`),
    ["scanner", "fixer", "gatekeeper", "fixer", "gatekeeper"].map((id) => `${id} succeeded`),
    where
  );
  // The night that was cut off has one folder, whose summary and logs cover all of it.
  const nightDir = join(dir, "runs", runs[0].metadata.night);
  const summary = readFileSync(join(nightDir, "summary.md"), "utf8");
  assert.match(summary, /\*\*Status:\*\* Finished/, where);
  assert.match(summary, /new → in_progress → pending_gate → retry → in_progress → pending_gate → done/, where);
  assert.equal(readFileSync(join(nightDir, "findings", `${findings[0].id}.log`), "utf8").trim().split("\n").length, history.length, where);
  // The failed gate is one lesson, however often its step ran, and the second attempt was given it.
  const lessons = await Lessons.open(join(dir, ".nightshift", "memory", "lessons.sqlite"), { repository: "o/r" });
  const learned = await lessons.since("");
  lessons.close();
  assert.deepEqual(learned.map(({ event }) => event), ["gate failed"], where);
  assert.deepEqual(history.filter(({ lessons: used }) => used).map(({ to_status: status }) => status), ["pending_gate"], where);
  // Its event log has every status change once and in order, and at most one restart.
  const nightLog = readFileSync(join(nightDir, "night.log"), "utf8");
  const changes = [...nightLog.matchAll(new RegExp(`Z ${findings[0].id} (?:\\w+ -> )?(\\w+) attempt=`, "g"))].map(([, status]) => status);
  assert.deepEqual(changes, history.map(({ to_status: status }) => status), where);
  assert.ok(nightLog.split("RESUMED").length <= 2, where);
  assert.match(nightLog, /night \S+ ended after .*\n$/, where);
  // So does Omega's report. Its logs stay readable even if a kill cut off a write.
  const folder = reportFolder(runs[0].metadata.night);
  const report = readFileSync(join(dir, "omega-reports", folder, "report.md"), "utf8");
  assert.match(report, /· Finished/, where);
  assert.match(report, /with 4 hand-offs between agents/, where);
  assert.ok(JSON.parse(readFileSync(join(dir, "omega-reports", folder, "omega-logs", "trace.json"), "utf8")).length > 50, where);
  return killedAfter;
}

test("killed after any side effect, the crew resumes without losing or repeating work", { timeout: 1_800_000 }, async (t) => {
  const covered = new Set();
  let next = 1;
  let kills = 0;
  let finished = false;
  const failures = [];
  const worker = async () => {
    while (!finished) {
      try {
        const killedAfter = await crashAndResume(t, next++);
        if (killedAfter === undefined) {
          finished = true;
        } else {
          kills += 1;
          covered.add(killedAfter);
        }
      } catch (error) {
        // Let the other workers finish first: one still running after the test ends would never be cleaned up.
        finished = true;
        failures.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, availableParallelism()) }, worker));
  if (failures.length > 0) throw failures[0];
  t.diagnostic(`${kills} kills, after: ${[...covered].join(", ")}`);
  for (const name of ["omega.createIfAbsent", "omega.claim", "omega.checkpoint", "omega.update", "addFinding", "saveDocs", "saveCodeReview", "finishScan", "addFixBranch", "transitionAll", "savePullRequest", "update", "tirion", "verify", "commitFix", "push", "createPullRequest", "savePoll", "mergePullRequest", "lessons.record", "addWorktree@verify", "removeWorktree@verify"]) {
    assert.ok(covered.has(name), `never killed after ${name}`);
  }
});
