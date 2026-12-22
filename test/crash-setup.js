// What crash.test.js and the supervisor's demo share: a target repository, Sonar and GitHub faked over HTTP, and the
// crew process that runs against them (crash-child.js).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { git } from "./helpers.js";

export const CHILD = fileURLToPath(new URL("./crash-child.js", import.meta.url));

// With proof.txt, it also reports the proof test, which passes only once app.js is fixed.
export const REPORT = `
  const fs = require("node:fs");
  const fixed = fs.readFileSync("app.js", "utf8").startsWith("fixed");
  const proof = fs.existsSync("proof.txt") ? '<testcase name="nightshift: reproduces">' + (fixed ? "" : "<failure/>") + "</testcase>" : "";
  fs.writeFileSync(process.argv[2], '<testsuite name="s"><testcase name="ok"/>' + proof + "</testsuite>");
`;

/** The settings of a crew that works on `repoPath` and talks to the services at `url`. */
export const crewEnv = (dir, repoPath, url) => ({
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
});

/**
 * Sonar and GitHub over HTTP, backed by a real bare repository. The first commit fails its gate, later ones pass.
 * Returns { counts, url, close }.
 */
export async function startServices(origin) {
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
  return { counts, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => server.close(done)) };
}
