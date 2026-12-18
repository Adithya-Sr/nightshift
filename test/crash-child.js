// Runs the real crew for crash.test.js, and kills itself after the side effect numbered KILL_AFTER.
// Only Tirion is replaced. Sonar and GitHub are the real clients, talking to the test's server.
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../src/config.js";
import { runCrew } from "../src/crew.js";
import { GitRepo } from "../src/git.js";
import { GitHubClient } from "../src/github.js";
import { rebuildLifecycleLogs, writeLifecycleLog } from "../src/log.js";
import { SonarClient } from "../src/sonar.js";
import { FindingsStore, acquireCrewLock } from "../src/store.js";

const config = { ...loadConfig(), pollMs: 20 };
const killAfter = Number(process.env.KILL_AFTER);
let count = 0;

function effect(name) {
  count += 1;
  if (count !== killAfter) return;
  appendFileSync(join(config.dataDir, "killed-after"), name);
  process.kill(process.pid, "SIGKILL");
}

function killable(target, names) {
  for (const name of names) {
    const original = target[name].bind(target);
    target[name] = (...args) => {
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
    writeFileSync(join(cwd, "app.js"), `fixed ${Math.random()}\n`);
  }
};
killable(fake, ["tirion"]);

const { errors } = await runCrew({
  config,
  store: killable(store, ["addFinding", "transition", "update", "savePoll", "finishScan"]),
  git: killable(new GitRepo(config), ["startAttempt", "addWorktree", "commitFix", "push", "removeWorktree"]),
  github: killable(new GitHubClient(config.github), ["createPullRequest", "mergePullRequest"]),
  sonar: new SonarClient(config.sonar),
  tirion: (...args) => fake.tirion(...args),
  log: () => {}
});
if (errors.length > 0) throw new Error(errors.join("\n"));
