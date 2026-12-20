import { existsSync } from "node:fs";
import { join } from "node:path";
import { SqliteDurableRunStore } from "@future-agi/omega-core";
import { createFixer } from "./agents/fixer.js";
import { createGatekeeper } from "./agents/gatekeeper.js";
import { createScanner } from "./agents/scanner.js";
import { loadConfig, requireFor } from "./config.js";
import { GitRepo } from "./git.js";
import { GitHubClient } from "./github.js";
import { consoleLog, rebuildLifecycleLogs, writeLifecycleLog } from "./log.js";
import { writeMainReport } from "./main-report.js";
import { createNight, describeNights } from "./night.js";
import { runAlone } from "./omega.js";
import { reportPullRequests } from "./pr-reports.js";
import { killLiveChildren, run, tail } from "./proc.js";
import { SonarClient } from "./sonar.js";
import { FindingsStore, acquireCrewLock } from "./store.js";
import { runTirion, runTirionReview } from "./tirion.js";

const CREW = ["scanner", "fixer", "gatekeeper"];
const COMMANDS = {
  start: { needs: CREW, run: (ctx) => createNight(ctx, { watch: true }).watch() },
  night: { needs: CREW, run: (ctx) => createNight(ctx).runNow() },
  scanner: { needs: ["scanner"], run: (ctx) => runAlone(createScanner(ctx)) },
  fixer: { needs: ["fixer"], run: (ctx) => runAlone(createFixer(ctx)) },
  // Without a wait, it polls each gate once.
  gatekeeper: { needs: ["gatekeeper"], run: (ctx) => runAlone(createGatekeeper({ ...ctx, config: { ...ctx.config, waitMs: 0 } })) },
  // The Scanner's pull request step by itself.
  reports: { needs: ["reports"], run: reportPullRequests }
};

function openStore(config) {
  const store = new FindingsStore(join(config.dataDir, "findings.sqlite"), {
    onTransition: (id) => {
      try {
        writeLifecycleLog(config.runsDir, store, id);
      } catch (error) {
        // The transition is already stored. The next start rebuilds this file from it.
        consoleLog(`log: couldn't write runs/history/${id}.log: ${error.message}`);
      }
    }
  });
  return store;
}

/** Omega's record of every scheduled run and hand-off. */
const openRunStore = (config) => SqliteDurableRunStore.open(join(config.dataDir, "omega-runs.sqlite"));

async function showStatus({ config, store, runStore }) {
  const findings = store.list();
  for (const { id, status, risk, attempt, pr_number: pr } of findings) {
    console.log(`${status.padEnd(13)} ${id}  risk ${risk ?? "not triaged"}  attempt ${attempt}${pr === null ? "" : `  PR #${pr}`}`);
    if (status === "needs_human") console.log(`              ${store.transitions(id).at(-1).note.replace(/\s+/g, " ").slice(0, 200)}`);
  }
  const lastRun = store.getScanState("last_run");
  console.log(`${findings.length} finding(s). Last scan: ${lastRun?.at ?? "never"}`);
  for (const line of await describeNights({ config, store, runStore })) console.log(line);
}

function requeue(config, store, ids) {
  if (ids.length === 0) throw new Error("Usage: npm run requeue -- <finding-id> [<finding-id> ...]");
  // All are checked first, so a typo doesn't leave only some of them requeued.
  const findings = [...new Set(ids)].map((id) => {
    const finding = store.get(id);
    if (!finding) throw new Error(`There is no finding ${id}`);
    if (!["failed", "needs_human"].includes(finding.status)) throw new Error(`${id} is ${finding.status}. Only failed and needs_human findings can be requeued.`);
    return finding;
  });
  for (const finding of findings) {
    // After a person steps in, the finding gets its full number of gate attempts again.
    store.transition(finding, "retry", { patch: { failed_gates: 0, pr_number: null }, note: "requeued by hand" });
    console.log(`${finding.id} will be picked up by the next Fixer run${config.guardrails && finding.risk === "high" ? ". It's high risk, so you'll have to merge its PR yourself" : ""}`);
  }
}

async function main([command, ...args]) {
  const config = loadConfig();
  if (command === "status" || command === "requeue") {
    const store = openStore(config);
    const runStore = await openRunStore(config);
    if (command === "status") await showStatus({ config, store, runStore });
    else requeue(config, store, args);
    runStore.close();
    store.close();
    return;
  }

  const selected = Object.hasOwn(COMMANDS, command ?? "") ? COMMANDS[command] : undefined;
  if (selected === undefined) throw new Error(`Usage: node src/cli.js ${[...Object.keys(COMMANDS), "status", "requeue <finding-id> ..."].join(" | ")}`);
  requireFor(selected.needs);
  if (config.repoPath && !existsSync(join(config.repoPath, ".git"))) throw new Error(`TARGET_REPO_PATH isn't a git checkout: ${config.repoPath}`);

  if (selected.needs.includes("fixer") || selected.needs.includes("reports")) {
    // A wrong TIRION_BIN would otherwise mark every finding failed, or leave every report incomplete.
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

  const runStore = await openRunStore(config);
  const updateReport = () => {
    try {
      writeMainReport({ config, store });
    } catch (error) {
      // Everything in it is in the store, so the next agent run writes it again.
      consoleLog(`report: couldn't write reports/main.md: ${error.message}`);
    }
  };
  const { errors } = await selected.run({
    config,
    store,
    runStore,
    updateReport,
    sonar: new SonarClient(config.sonar),
    github: new GitHubClient(config.github),
    git: new GitRepo(config),
    tirion: (prompt, cwd) => runTirion(config.tirion, prompt, cwd),
    tirionReview: (prompt, schema, cwd) => runTirionReview(config.tirion, prompt, schema, cwd),
    log: consoleLog
  });
  updateReport();
  await showStatus({ config, store, runStore });
  runStore.close();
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
