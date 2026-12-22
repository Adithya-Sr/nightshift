// Runs the real crew for crash.test.js, and kills itself after the side effect numbered KILL_AFTER.
// Only Tirion is replaced. Sonar and GitHub are the real clients, talking to the test's server.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SqliteDurableRunStore } from "@future-agi/omega-core";
import { loadConfig } from "../src/config.js";
import { GitRepo } from "../src/git.js";
import { GitHubClient } from "../src/github.js";
import { Lessons } from "../src/lessons.js";
import { rebuildLifecycleLogs, writeLifecycleLog } from "../src/log.js";
import { writeMainReport } from "../src/main-report.js";
import { createNight } from "../src/night.js";
import { SonarClient } from "../src/sonar.js";
import { FindingsStore, acquireCrewLock } from "../src/store.js";
import { restartFromEnv } from "../src/supervisor.js";

const loaded = loadConfig();
// One test run instead of five: flaky test detection has its own tests, and this crew starts over a hundred times.
const config = { ...loaded, pollMs: 20, tests: { ...loaded.tests, runs: 1 } };
const killAfter = Number(process.env.KILL_AFTER);
let count = 0;
// Side effects while a fix is checked, before its branch moves, are named with @verify.
let inVerify = false;

function effect(name) {
  count += 1;
  if (count !== killAfter) return;
  appendFileSync(join(config.dataDir, "killed-after"), inVerify ? `${name}@verify` : name);
  process.kill(process.pid, "SIGKILL");
}

function killable(target, methods, prefix = "") {
  for (const method of methods) {
    const name = prefix + method;
    const original = target[method].bind(target);
    target[method] = (...args) => {
      const result = original(...args);
      if (!(result instanceof Promise)) {
        effect(name);
        return result;
      }
      return result.then((value) => {
        effect(name);
        return value;
      });
    };
  }
  return target;
}

acquireCrewLock(config.dataDir);
const store = new FindingsStore(join(config.dataDir, "findings.sqlite"), {
  onTransition: (id) => writeLifecycleLog(config.runsDir, store, id)
});
rebuildLifecycleLogs(config.runsDir, store);

const fake = {
  tirion: async (prompt, cwd) => {
    appendFileSync(join(config.dataDir, "tirion-runs"), "x");
    // For the demo of the supervisor: the first Tirion run waits until the process is killed.
    if (process.env.HANG_FIRST_TIRION && readFileSync(join(config.dataDir, "tirion-runs"), "utf8").length === 1) {
      writeFileSync(join(config.dataDir, "tirion-running"), String(process.pid));
      // A timer keeps the process alive, as a real Tirion run would.
      await new Promise(() => setInterval(() => {}, 1000));
    }
    writeFileSync(join(cwd, "app.js"), `fixed ${Math.random()}\n`);
    // The proof test, which the test command reports as failing until app.js is fixed.
    writeFileSync(join(cwd, "proof.txt"), "nightshift: reproduces\n");
  }
};
killable(fake, ["tirion"]);

// Also killable once the tests have passed, when the fix is committed but its branch hasn't moved yet.
const repo = new GitRepo(config);
const commitFix = repo.commitFix.bind(repo);
repo.commitFix = (dir, branch, baseSha, message, verify) =>
  commitFix(dir, branch, baseSha, message, async () => {
    inVerify = true;
    try {
      await verify();
    } finally {
      inVerify = false;
    }
    effect("verify");
  });

const lessons = await Lessons.open(join(config.dataDir, "memory", "lessons.sqlite"), { repository: config.github.repository });
killable(lessons, ["record"], "lessons.");

const runStore = await SqliteDurableRunStore.open(join(config.dataDir, "omega-runs.sqlite"));
const { errors } = await createNight({
  config,
  lessons,
  runStore: killable(runStore, ["createIfAbsent", "claim", "checkpoint", "update", "recoverStale"], "omega."),
  store: killable(store, ["addFinding", "addFixBranch", "transitionAll", "savePullRequest", "update", "savePoll", "finishScan", "saveDocs", "saveCodeReview"]),
  git: killable(repo, ["startAttempt", "addWorktree", "commitFix", "push", "removeWorktree"]),
  github: killable(new GitHubClient(config.github), ["createPullRequest", "updatePullRequest", "mergePullRequest"]),
  sonar: new SonarClient(config.sonar),
  tirion: (...args) => fake.tirion(...args),
  tirionReview: async () => ({ bugs: [] }),
  updateReport: () => writeMainReport({ config, store }),
  log: () => {}
}, { restart: restartFromEnv() }).runNow();
if (errors.length > 0) throw new Error(errors.join("\n"));
