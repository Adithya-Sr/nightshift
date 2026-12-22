import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { SqliteDurableRunStore } from "@future-agi/omega-core";
import { approveFix, rejectFix } from "./approval.js";
import { Lessons } from "./lessons.js";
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
import { originOf } from "./fix-prs.js";
import { reportPullRequests, updatePullRequestReports } from "./pr-reports.js";
import { killLiveChildren, run, tail } from "./proc.js";
import { requeueFindings } from "./requeue.js";
import { SonarClient } from "./sonar.js";
import { FindingsStore, acquireCrewLock } from "./store.js";
import { refreshData } from "./refresh.js";
import { createSupervisor, openNightIn, restartFromEnv } from "./supervisor.js";
import { recordingTirion } from "./usage.js";
import { runTirion, runTirionReview } from "./tirion.js";

const CREW = ["scanner", "fixer", "gatekeeper"];
const COMMANDS = {
  // What `npm start` runs as its child process, see superviseCrew.
  crew: { needs: CREW, run: (ctx) => createNight(ctx, { watch: true, restart: restartFromEnv() }).watch() },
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

/** Omega's memory of what earlier fixes taught, one store for all nights. */
const openLessons = (config) =>
  Lessons.open(join(config.dataDir, "memory", "lessons.sqlite"), { repository: config.github.repository || config.sonar.projectKey, log: consoleLog });

/** Omega's record of every scheduled run and hand-off. */
const openRunStore = (config) => SqliteDurableRunStore.open(join(config.dataDir, "omega-runs.sqlite"));

async function showStatus({ config, store, runStore }) {
  const findings = store.list().filter(({ status }) => status !== "dropped");
  for (const finding of findings) {
    const { id, status, risk, attempt, pr_number: pr } = finding;
    const origin = originOf(store, finding);
    console.log(`${status.padEnd(17)} ${id}  risk ${risk ?? "not triaged"}  attempt ${attempt}${origin ? `  found in ${origin}` : ""}${pr === null ? "" : `  fix in PR #${pr}`}`);
    if (status === "awaiting_approval") console.log(`              npm run approve -- ${id}`);
    if (["needs_human", "failed"].includes(status)) console.log(`              ${(store.transitions(id).at(-1).note ?? "no reason recorded").replace(/\s+/g, " ").slice(0, 200)}`);
  }
  const lastRun = store.getScanState("last_run");
  console.log(`${findings.length} finding(s). Last scan: ${lastRun?.at ?? "never"}`);
  for (const line of await describeNights({ config, store, runStore })) console.log(line);
}

function requeue(config, store, ids) {
  if (ids.length === 0) throw new Error("Usage: npm run requeue -- <finding-id> [<finding-id> ...]");
  for (const id of requeueFindings(store, ids)) {
    const finding = store.get(id);
    const next = finding.status === "retry" ? "picked up by the next Fixer run" : `checked again by the next Gatekeeper run, in PR #${finding.pr_number}`;
    console.log(`${id} will be ${next}${config.guardrails && finding.risk === "high" ? ". It's high risk, so its PR will wait for your approval" : ""}`);
  }
}

async function approve(config, store, [id]) {
  if (id === undefined) throw new Error("Usage: npm run approve -- <finding-id>");
  requireFor(["gatekeeper"]);
  console.log(await approveFix({ store, github: new GitHubClient(config.github), sonar: new SonarClient(config.sonar) }, id));
}

async function reject(config, store, [id, ...reason]) {
  if (id === undefined) throw new Error("Usage: npm run reject -- <finding-id> [reason]");
  const lessons = await openLessons(config);
  try {
    console.log(await rejectFix({ store, lessons }, id, reason.join(" ")));
  } finally {
    lessons.close();
  }
}

/** Commands for a person, which work while the crew is running. Every change they make is one checked transition. */
const PERSON_COMMANDS = {
  status: async (config, store) => {
    const runStore = await openRunStore(config);
    await showStatus({ config, store, runStore });
    runStore.close();
  },
  requeue,
  approve,
  reject
};

/** Refuses to start what can't work: missing settings, a wrong TARGET_REPO_PATH or TIRION_BIN. */
async function preflight(config, needs) {
  requireFor(needs);
  if (config.repoPath && !existsSync(join(config.repoPath, ".git"))) throw new Error(`TARGET_REPO_PATH isn't a git checkout: ${config.repoPath}`);
  if (needs.includes("fixer") || needs.includes("reports")) {
    // A wrong TIRION_BIN would otherwise mark every finding failed, or leave every report incomplete.
    const version = await run(config.tirion.bin, ["--version"], { timeoutMs: 60_000 });
    if (version.code !== 0) throw new Error(`${config.tirion.bin} --version failed: ${tail(version)}`);
  }
}

/**
 * `npm start`: runs the crew as a child process and restarts it when it exits unexpectedly. The checks run here first,
 * so that a setting that can't work fails once instead of on every restart. Ctrl-C stops the child and its children.
 */
async function superviseCrew(config) {
  await preflight(config, CREW);
  // Another crew would make every child exit at once.
  acquireCrewLock(config.dataDir)();
  const supervisor = createSupervisor({
    command: process.execPath,
    args: [fileURLToPath(import.meta.url), "crew"],
    restartDelayMs: config.restartDelayMs,
    maxRestarts: config.maxRestarts,
    readNight: () => openNightIn(config.dataDir),
    log: consoleLog
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => supervisor.stop());
  const { status } = await supervisor.run();
  if (status === "gave_up") process.exitCode = 1;
  if (status === "stopped") process.exitCode = 130;
}

/** `npm run refresh`: forgets all the crew's data after a confirmation, or at once with --yes. */
async function refresh(config, args) {
  const names = await refreshData({
    config,
    confirm: async (found) => {
      console.log(`This deletes everything in ${config.dataDir}:\n${found.map((name) => `  ${name}`).join("\n")}`);
      console.log("That is every finding and its history, Omega's runs and memory of lessons, and the Tirion costs. reports/, runs/ and omega-reports/ are kept.");
      if (args.includes("--yes")) return true;
      if (!process.stdin.isTTY) throw new Error("Run it in a terminal to confirm, or add --yes: npm run refresh -- --yes");
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return (await prompt.question('Type "yes" to delete it: ')).trim().toLowerCase() === "yes";
      } finally {
        prompt.close();
      }
    }
  });
  if (names === undefined) console.log("Nothing was deleted.");
  else if (names.length === 0) console.log("There is nothing to forget.");
  else console.log("Done. The next night starts afresh. Branches and pull requests on GitHub are left as they are.");
}

async function main([command, ...args]) {
  const config = loadConfig();
  if (command === "refresh") {
    await refresh(config, args);
    return;
  }
  if (command === "start") {
    await superviseCrew(config);
    return;
  }
  if (Object.hasOwn(PERSON_COMMANDS, command ?? "")) {
    const store = openStore(config);
    try {
      await PERSON_COMMANDS[command](config, store, args);
    } finally {
      store.close();
    }
    return;
  }

  const selected = Object.hasOwn(COMMANDS, command ?? "") ? COMMANDS[command] : undefined;
  if (selected === undefined) throw new Error(`Usage: node src/cli.js ${["start", ...Object.keys(COMMANDS), "status", "requeue <finding-id> ...", "approve <finding-id>", "reject <finding-id> [reason]", "refresh [--yes]"].join(" | ")}`);
  await preflight(config, selected.needs);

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
  const lessons = await openLessons(config);
  const updateReport = () => {
    try {
      writeMainReport({ config, store });
      updatePullRequestReports({ config, store });
    } catch (error) {
      // Everything in it is in the store, so the next agent run writes it again.
      consoleLog(`report: couldn't update reports/: ${error.message}`);
    }
  };
  const { errors } = await selected.run({
    config,
    store,
    runStore,
    lessons,
    updateReport,
    sonar: new SonarClient(config.sonar),
    github: new GitHubClient(config.github),
    git: new GitRepo(config),
    // Every run is stored with its cost, also those of one-off commands such as `npm run fixer`.
    ...recordingTirion(
      { store, log: consoleLog },
      { tirion: (prompt, cwd) => runTirion(config.tirion, prompt, cwd), tirionReview: (prompt, schema, cwd) => runTirionReview(config.tirion, prompt, schema, cwd) }
    ),
    log: consoleLog
  });
  updateReport();
  await showStatus({ config, store, runStore });
  runStore.close();
  lessons.close();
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
