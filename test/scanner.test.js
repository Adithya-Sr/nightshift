import assert from "node:assert/strict";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { createScanner } from "../src/agents/scanner.js";
import { loadConfig, parsePorts } from "../src/config.js";
import { findFlaky } from "../src/flaky.js";
import { GitRepo } from "../src/git.js";
import { parseJUnit } from "../src/junit.js";
import { runAlone } from "../src/omega.js";
import { diffScan, identify, scanPorts } from "../src/portscan.js";
import { run } from "../src/proc.js";
import { createRepo, git, tempDir, tempStore } from "./helpers.js";

const outcome = (name, result) => ({ suite: "", name, classname: "c", file: "f", outcome: result, message: result === "failed" ? "boom" : "" });
const open = (service, identified = true) => ({ service, identified });

test("JUnit reports are read with nesting, entities, CDATA and skips", () => {
  const tests = parseJUnit(`<?xml version="1.0"?><testsuites><testsuite name="outer">
    <testcase name="a &lt; b" classname="x"/>
    <testsuite name="inner"><testcase name="bad"><failure message="no &amp; no"><![CDATA[<testcase name="fake"/>]]></failure></testcase></testsuite>
    <testcase name="off"><skipped/></testcase></testsuite></testsuites>`);
  assert.deepEqual(
    tests.map(({ suite, name, outcome: result, message }) => [suite, name, result, message]),
    [["outer", "a < b", "passed", ""], ["outer > inner", "bad", "failed", "no & no"], ["outer", "off", "skipped", ""]]
  );
});

test("only tests that both pass and fail are flaky", () => {
  const runs = ["passed", "failed", "passed"].map((mixed) => [outcome("good", "passed"), outcome("bad", "failed"), outcome("mixed", mixed), outcome("off", "skipped")]);
  const flaky = findFlaky(runs);
  assert.deepEqual(flaky.map(({ identity, passed, failed }) => [identity.name, passed, failed]), [["mixed", 2, 1]]);
});

test("two tests with one name, one always failing, aren't flaky", () => {
  const runs = [1, 2].map(() => [outcome("same", "passed"), outcome("same", "failed")]);
  assert.deepEqual(findFlaky(runs), []);
});

test("a port scan reports only what changed since the baseline", () => {
  const before = { host: "h", scanned: [1, 2, 3, 4], services: { 1: open("ssh (A)"), 2: open("http (B)"), 4: open("ftp") } };
  const now = { host: "h", scanned: [1, 2, 3, 4, 5], services: { 1: open("ssh (C)"), 2: open("unknown", false), 3: open("http"), 5: open("redis") } };
  const { changes, baseline } = diffScan(before, now);
  assert.deepEqual(changes, [
    { port: 1, change: "service_changed", service: "ssh (C)", previous: "ssh (A)" },
    { port: 3, change: "opened", service: "http" }
  ]);
  assert.deepEqual(baseline.services[2], open("http (B)"), "a silent service keeps its known name");
  assert.deepEqual(baseline.services[5], open("redis"), "a newly covered port joins the baseline unreported");
  assert.equal(baseline.services[4], undefined);
});

test("a first scan or a new host only sets the baseline", () => {
  const scan = { host: "h", scanned: [1], services: { 1: open("ssh") } };
  assert.deepEqual(diffScan(undefined, scan).changes, []);
  assert.deepEqual(diffScan({ ...scan, host: "other", services: {} }, scan).changes, []);
});

test("banners with a changing time give a stable name", () => {
  assert.equal(identify(2525, "220 mx ESMTP Mon 10:00:00\r\n").service, identify(2525, "220 mx ESMTP Tue 11:11:11\r\n").service);
  assert.equal(identify(22, "SSH-2.0-OpenSSH_9.6\r\n").service, "ssh (OpenSSH_9.6)");
});

test("port specs are parsed and bad ones refused", () => {
  assert.deepEqual(parsePorts("80, 20-22,21"), [20, 21, 22, 80]);
  for (const spec of ["0", "70000", "9-1", "ssh", ","]) assert.throws(() => parsePorts(spec));
});

test("a command that leaves a background process holding its output still returns", { timeout: 20_000 }, async (t) => {
  const script = `
    const { spawn } = require("node:child_process");
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 15000)"], { stdio: "inherit", detached: true });
    child.unref();
    console.log(child.pid);
  `;
  const started = Date.now();
  const result = await run(process.execPath, ["-e", script]);
  t.after(() => process.kill(Number(result.stdout)));
  assert.equal(result.code, 0);
  assert.ok(Date.now() - started < 10_000);
});

/** A scanner context with a real repository whose one flaky test fails on every second run. */
async function scannerContext(t) {
  const dir = tempDir(t);
  const counter = join(dir, "counter").replaceAll("\\", "/");
  const { repoPath } = createRepo(dir, {
    "sample.test.js": `
      const { appendFileSync, readFileSync } = require("node:fs");
      const { test } = require("node:test");
      test("steady", () => {});
      test("always broken", () => { throw new Error("no"); });
      test("sometimes", () => {
        appendFileSync(${JSON.stringify(counter)}, "x");
        if (readFileSync(${JSON.stringify(counter)}).length % 2 === 0) throw new Error("unlucky");
      });
    `
  });
  const server = createServer((socket) => socket.on("error", () => {}).end("SSH-2.0-Test_1\r\n"));
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  const { port } = server.address();
  const config = {
    ...loadConfig({ TARGET_REPO_PATH: repoPath, SONAR_TOKEN: "t", SONAR_PROJECT_KEY: "p", SCAN_TARGET_HOST: "127.0.0.1", SCAN_PORTS: String(port) }),
    dataDir: join(dir, "data")
  };
  const store = tempStore(t);
  const sonar = {
    openIssues: async () => [{ key: "I1", rule: "js:S1", severity: "MAJOR", message: "m", component: "p:a.js" }],
    openHotspots: async () => [],
    rule: async () => undefined,
    pageFor: () => "url"
  };
  return { port, repoPath, ctx: { config, store, sonar, git: new GitRepo(config), tirionReview: async () => ({ bugs: [] }), log: () => {} } };
}

test("a scan stores each kind of finding once and leaves the repository alone", async (t) => {
  const { ctx, port, repoPath } = await scannerContext(t);
  const branches = () => [git(repoPath, "for-each-ref", "refs/heads"), git(repoPath, "ls-remote", "--heads", "origin")];
  const before = branches();
  const baseline = { host: "127.0.0.1", scanned: [port], services: {} };
  ctx.store.setScanState("port_baseline", baseline);

  const { errors, handoff } = await runAlone(createScanner(ctx));
  assert.deepEqual(errors, []);
  assert.deepEqual([handoff.toAgentId, { ...handoff.payload }], ["fixer", { findings: 3 }]);
  assert.equal(ctx.store.list().length, 3);
  const byType = Object.fromEntries(ctx.store.list().map((finding) => [finding.type, finding.detail]));
  assert.equal(byType.cve.issue, "I1");
  assert.equal(byType.flaky_test.name, "sometimes");
  assert.deepEqual([byType.flaky_test.passed, byType.flaky_test.failed], [3, 2]);
  assert.deepEqual(byType.attack_surface, { host: "127.0.0.1", port, change: "opened", service: "ssh (Test_1)" });

  // As if the first run had died before saving its baseline.
  ctx.store.setScanState("port_baseline", baseline);
  assert.deepEqual((await runAlone(createScanner(ctx))).errors, []);
  assert.equal(ctx.store.list().length, 3);
  assert.deepEqual(ctx.store.getScanState("port_baseline").services[port], { service: "ssh (Test_1)", identified: true });

  assert.deepEqual(branches(), before);
  assert.equal(git(repoPath, "status", "--porcelain"), "");
});

test("one failing source is reported, and the others still run", async (t) => {
  const { ctx } = await scannerContext(t);
  ctx.sonar.openIssues = async () => {
    throw new Error("401");
  };
  const { errors } = await runAlone(createScanner(ctx));
  assert.deepEqual(ctx.store.list().map(({ type }) => type), ["flaky_test"]);
  assert.deepEqual(errors, ["pull_sonar_issues: 401"]);
  assert.deepEqual(ctx.store.getScanState("last_run").errors, errors);
});

test("a host that answers nothing is an error, not an empty baseline", async () => {
  const server = createServer();
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address();
  await new Promise((closed) => server.close(closed));
  // A refusal is an answer. 192.0.2.1 is reserved for documentation and never replies.
  assert.deepEqual((await scanPorts({ host: "127.0.0.1", ports: [port], timeoutMs: 3000 })).services, {});
  await assert.rejects(scanPorts({ host: "192.0.2.1", ports: [9], timeoutMs: 100 }), /old baseline was kept/);
});
