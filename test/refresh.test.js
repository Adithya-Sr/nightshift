import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SqliteDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { Lessons } from "../src/lessons.js";
import { refreshData } from "../src/refresh.js";
import { FindingsStore, acquireCrewLock } from "../src/store.js";
import { cve, tempDir } from "./helpers.js";

/** A home with a findings store, Omega's runs and memory, a worktree, and reports and logs. */
async function setUp(t) {
  const dir = tempDir(t);
  const config = loadConfig({ NIGHTSHIFT_HOME: dir });
  const store = new FindingsStore(join(config.dataDir, "findings.sqlite"));
  store.addFinding(cve);
  store.close();
  (await SqliteDurableRunStore.open(join(config.dataDir, "omega-runs.sqlite"))).close();
  const lessons = await Lessons.open(join(config.dataDir, "memory", "lessons.sqlite"), { repository: "o/r" });
  await lessons.record({ id: "cve-1", type: "cve", detail: { rule: "js:S1" } }, { key: "k", event: "fix failed", text: "A fix of this kind failed." });
  lessons.close();
  mkdirSync(join(config.dataDir, "worktrees", "cve-1-abcd"), { recursive: true });
  const kept = [join(dir, "reports", "main.md"), join(dir, "runs", "night-x", "night.log"), join(dir, "runs", "history", "cve-1.log"), join(dir, "omega-reports", "x", "report.md")];
  for (const file of kept) {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "x");
  }
  return { config, kept };
}

const yes = async () => true;

test("refresh forgets the findings, Omega's runs and memory, and keeps the reports and logs", async (t) => {
  const { config, kept } = await setUp(t);
  let asked;
  const names = await refreshData({ config, confirm: async (found) => ((asked = found), true) });
  assert.deepEqual(asked, names);
  for (const name of ["findings.sqlite", "omega-runs.sqlite", "memory", "worktrees"]) assert.ok(names.includes(name), name);
  assert.deepEqual(readdirSync(config.dataDir).filter((name) => !name.startsWith("crew.lock")), []);
  for (const file of kept) assert.equal(existsSync(file), true, file);

  const store = new FindingsStore(join(config.dataDir, "findings.sqlite"));
  assert.deepEqual(store.list(), []);
  store.close();
  const lessons = await Lessons.open(join(config.dataDir, "memory", "lessons.sqlite"), { repository: "o/r" });
  assert.deepEqual(await lessons.since(""), []);
  lessons.close();
  // Opening the stores again created them, empty. Without them nothing is left.
  await refreshData({ config, confirm: yes });
  assert.deepEqual(await refreshData({ config, confirm: yes }), [], "nothing left the second time");
});

test("refresh deletes nothing without a confirmation, or while a crew is running", async (t) => {
  const { config } = await setUp(t);
  const data = () => readdirSync(config.dataDir).filter((name) => !name.startsWith("crew.lock"));
  const before = data();
  assert.equal(await refreshData({ config, confirm: async () => false }), undefined);
  const release = acquireCrewLock(config.dataDir);
  try {
    await assert.rejects(refreshData({ config, confirm: yes }), /already running/);
  } finally {
    release();
  }
  assert.deepEqual(data(), before);
});
