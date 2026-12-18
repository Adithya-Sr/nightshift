import { existsSync } from "node:fs";
import { join } from "node:path";
import { runFixer } from "./agents/fixer.js";
import { runGatekeeper } from "./agents/gatekeeper.js";
import { runScanner } from "./agents/scanner.js";
import { loadConfig, requireFor } from "./config.js";
import { runCrew } from "./crew.js";
import { GitRepo } from "./git.js";
import { GitHubClient } from "./github.js";
import { consoleLog, rebuildLifecycleLogs, writeLifecycleLog } from "./log.js";
import { killLiveChildren, run, tail } from "./proc.js";
import { SonarClient } from "./sonar.js";
import { FindingsStore, acquireCrewLock } from "./store.js";
import { runTirion } from "./tirion.js";

const COMMANDS = {
  crew: { needs: ["scanner", "fixer", "gatekeeper"], run: runCrew },
  scanner: { needs: ["scanner"], run: runScanner },
  fixer: { needs: ["fixer"], run: runFixer },
  gatekeeper: { needs: ["gatekeeper"], run: runGatekeeper }
};

function openStore(config) {
  const store = new FindingsStore(join(config.dataDir, "findings.sqlite"), {
    onTransition: (id) => {
      try {
        writeLifecycleLog(config.runsDir, store, id);
      } catch (error) {
        // The transition is already stored. The next start rebuilds this file from it.
        consoleLog(`log: couldn't write runs/${id}.log: ${error.message}`);
      }
    }
  });
  return store;
}

function showStatus(store) {
  const findings = store.list();
  for (const { id, status, attempt, pr_number: pr } of findings) {
    console.log(`${status.padEnd(13)} ${id}  attempt ${attempt}${pr === null ? "" : `  PR #${pr}`}`);
  }
  const lastRun = store.getScanState("last_run");
  console.log(`${findings.length} finding(s). Last scan: ${lastRun?.at ?? "never"}`);
}

function requeue(store, id) {
  const finding = id && store.get(id);
  if (!finding) throw new Error(id ? `There is no finding ${id}` : "Usage: npm run requeue -- <finding-id>");
  // After a person steps in, the finding gets its full number of gate attempts again.
  store.transition(finding, "retry", { patch: { failed_gates: 0, pr_number: null }, note: "requeued by hand" });
  console.log(`${id} will be picked up by the next Fixer run`);
}

async function main([command, argument]) {
  const config = loadConfig();
  if (command === "status" || command === "requeue") {
    const store = openStore(config);
    if (command === "status") showStatus(store);
    else requeue(store, argument);
    store.close();
    return;
  }

  const selected = Object.hasOwn(COMMANDS, command ?? "") ? COMMANDS[command] : undefined;
  if (selected === undefined) throw new Error(`Usage: node src/cli.js ${[...Object.keys(COMMANDS), "status", "requeue <finding-id>"].join(" | ")}`);
  requireFor(selected.needs);
  if (config.repoPath && !existsSync(join(config.repoPath, ".git"))) throw new Error(`TARGET_REPO_PATH isn't a git checkout: ${config.repoPath}`);

  if (selected.needs.includes("fixer")) {
    // A wrong TIRION_BIN would otherwise mark every finding failed.
    const version = await run(config.tirion.bin, ["--version"], { timeoutMs: 60_000 });
    if (version.code !== 0) throw new Error(`${config.tirion.bin} --version failed: ${tail(version)}`);
  }

  const release = acquireCrewLock(config.dataDir);
  const store = openStore(config);
  rebuildLifecycleLogs(config.runsDir, store);
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
    process.on(signal, () => {
      killLiveChildren();
      process.exit(code);
    });
  }

  const { errors } = await selected.run({
    config,
    store,
    sonar: new SonarClient(config.sonar),
    github: new GitHubClient(config.github),
    git: new GitRepo(config),
    tirion: (prompt, cwd) => runTirion(config.tirion, prompt, cwd),
    log: consoleLog
  });
  showStatus(store);
  store.close();
  release();
  if (errors.length > 0) {
    console.error(`Finished with errors:\n${errors.map((error) => `- ${error}`).join("\n")}`);
    process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
