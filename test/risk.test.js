import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import { riskReasons } from "../src/risk.js";
import { FindingsStore } from "../src/store.js";
import { cve, tempDir } from "./helpers.js";

const { risk } = loadConfig({});
const sonar = (detail) => ({ type: "cve", detail: { severity: "MAJOR", component: "shop:src/cart.js", ...detail } });

test("ordinary findings are low risk", () => {
  assert.deepEqual(riskReasons(sonar(), risk), []);
  assert.deepEqual(riskReasons({ type: "flaky_test", detail: { file: "test/cart.test.js", classname: "test" } }, risk), []);
});

test("Sonar issues at or above the severity threshold are high risk", () => {
  for (const severity of ["CRITICAL", "BLOCKER"]) assert.equal(riskReasons(sonar({ severity }), risk).length, 1);
  assert.deepEqual(riskReasons(sonar({ severity: "BLOCKER" }), { ...risk, severity: "BLOCKER" }).length, 1);
  assert.deepEqual(riskReasons(sonar({ severity: "CRITICAL" }), { ...risk, severity: "BLOCKER" }), []);
});

test("the highest of Sonar's old and new severities counts, and an unknown one is high risk", () => {
  assert.match(riskReasons(sonar({ impacts: [{ severity: "LOW" }, { severity: "HIGH" }] }), risk)[0], /CRITICAL/);
  assert.deepEqual(riskReasons(sonar({ severity: undefined, impacts: [{ severity: "MEDIUM" }] }), risk), []);
  assert.match(riskReasons(sonar({ severity: undefined }), risk)[0], /unknown/);
});

test("auth, crypto and config paths are high risk, but the project key isn't a path", () => {
  for (const path of ["src/Auth/user.js", "lib/crypto.js", "config/app.js", "deploy/docker-compose.yml"]) {
    assert.match(riskReasons(sonar({ component: `shop:${path}` }), risk)[0], /sensitive path/, path);
  }
  assert.equal(riskReasons({ type: "flaky_test", detail: { file: "test/login.test.js" } }, risk).length, 1);
  assert.deepEqual(riskReasons(sonar({ component: "auth-service:src/cart.js" }), risk), []);
});

test("network exposure is always high risk", () => {
  assert.equal(riskReasons({ type: "attack_surface", detail: { host: "h", port: 6379 } }, risk).length, 1);
});

test("hotspots and bugs from an AI review always go to a person", () => {
  assert.equal(riskReasons({ type: "hotspot", detail: { component: "shop:src/cart.js" } }, risk).length, 1);
  assert.equal(riskReasons({ type: "code_bug", detail: { file: "src/cart.js", severity: "MINOR" } }, risk).length, 1);
});

test("the rule's settings are read and checked", () => {
  const custom = loadConfig({ RISK_SEVERITY: "major", RISK_PATHS: "Payments, billing" }).risk;
  assert.deepEqual(custom, { severity: "MAJOR", paths: ["payments", "billing"] });
  assert.throws(() => loadConfig({ RISK_SEVERITY: "HIGH" }), /RISK_SEVERITY/);
});

test("a store from before triage gains the risk field and keeps its findings", (t) => {
  const path = join(tempDir(t), "findings.sqlite");
  const before = new FindingsStore(path);
  const { id } = before.addFinding(cve);
  before.close();
  const db = new DatabaseSync(path);
  db.exec("ALTER TABLE findings DROP COLUMN risk");
  db.close();

  const after = new FindingsStore(path);
  try {
    assert.equal(after.get(id).risk, null);
    assert.equal(after.update(id, { risk: "high" }).risk, "high");
  } finally {
    after.close();
  }
});
