// `npm run demo:plug`: pulls the plug on a crew in the middle of a Tirion run, and shows the supervisor of `npm start`
// restarting it and Omega resuming the night. Everything runs on this computer: a throwaway repository, Sonar and
// GitHub faked over HTTP on 127.0.0.1, and a Tirion that only writes a fix. Prints PASS if no finding lost work or
// repeated work that was finished.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { killTree } from "../src/proc.js";
import { FindingsStore } from "../src/store.js";
import { createSupervisor, openNightIn } from "../src/supervisor.js";
import { CHILD, REPORT, crewEnv, startServices } from "../test/crash-setup.js";
import { GIT_ENV, createRepo } from "../test/helpers.js";

const EXPECTED = ["new 0", "in_progress 1", "pending_gate 1", "retry 1", "in_progress 2", "pending_gate 2", "done 2"];
const WAIT_MS = 180_000;

/** The one file in a folder whose name matches, or undefined. */
const only = (dir, pattern) => (existsSync(dir) ? readdirSync(dir).find((name) => pattern.test(name)) : undefined);

/** Runs the demo. Returns { pass, failures, lines }: what the night log and report say about the restart. */
export async function runDemo({ log = console.log } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "nightshift-demo-"));
  const dataDir = join(dir, ".nightshift");
  const { origin, repoPath } = createRepo(dir, { "app.js": "old\n", "report.cjs": REPORT });
  const services = await startServices(origin);
  const supervisorLines = [];
  try {
    const supervisor = createSupervisor({
      command: process.execPath,
      args: [CHILD],
      // Settings a .env file might hold are fixed here, so that the demo behaves the same everywhere.
      env: {
        ...GIT_ENV,
        ...crewEnv(dir, repoPath, services.url),
        HANG_FIRST_TIRION: "1",
        NIGHT_HOURS: "0",
        GUARDRAILS: "TRUE",
        PROOF_TESTS: "TRUE",
        RISK_SEVERITY: "CRITICAL",
        RISK_PATHS: "auth",
        TEST_SETUP_COMMAND: ""
      },
      restartDelayMs: 1000,
      maxRestarts: 3,
      readNight: () => openNightIn(dataDir),
      log: (line) => {
        supervisorLines.push(line);
        log(line);
      }
    });
    let settled;
    const running = supervisor.run().then((result) => (settled = result));

    log("demo: started a night, waiting until Tirion is running");
    const started = Date.now();
    // `settled` is set by the supervisor's promise while this loop sleeps.
    const tirionStarted = () => existsSync(join(dataDir, "tirion-running"));
    const crewEnded = () => settled !== undefined;
    const timedOut = () => Date.now() - started >= WAIT_MS;
    while (!tirionStarted() && !crewEnded() && !timedOut()) await sleep(100);
    if (crewEnded() || !tirionStarted()) {
      supervisor.stop();
      await running;
      return { pass: false, failures: ["Tirion never started"], lines: [] };
    }
    log(`demo: Tirion is running. Killing the crew process ${supervisor.child().pid} and everything it started`);
    killTree(supervisor.child());
    const result = await running;
    const exitedAt = /crew process exited with code (\S+)/.exec(supervisorLines.join("\n"))?.[1];

    const store = new FindingsStore(join(dataDir, "findings.sqlite"));
    const findings = store.list();
    const history = findings.length === 1 ? store.transitions(findings[0].id).map(({ to_status: status, attempt }) => `${status} ${attempt}`) : [];
    store.close();
    const night = only(join(dir, "runs"), /^night-/);
    const folder = only(join(dir, "omega-reports"), /_UTC$/);
    const nightLog = night ? readFileSync(join(dir, "runs", night, "night.log"), "utf8") : "";
    const report = folder ? readFileSync(join(dir, "omega-reports", folder, "report.md"), "utf8") : "";
    const tirionRuns = readFileSync(join(dataDir, "tirion-runs"), "utf8").length;

    const checks = [
      [result.status === "finished" && result.restarts === 1, `the supervisor restarted the crew once and the night finished (${result.status}, ${result.restarts} restarts)`],
      // 0 or 13 would mean that it quit by itself.
      [exitedAt !== undefined && !["0", "13"].includes(exitedAt), `the crew was killed, not finished (exit code ${exitedAt})`],
      [findings.length === 1, `one finding (${findings.length})`],
      [history.join(", ") === EXPECTED.join(", "), `the finding went through each step once (${history.join(", ")})`],
      [services.counts.created === 1 && services.counts.merged === 1, `one pull request, merged once (${services.counts.created} opened, ${services.counts.merged} merged)`],
      [tirionRuns === 3, `only the Tirion run that was killed was repeated (${tirionRuns} runs, 3 expected)`],
      [/restarted automatically/.test(nightLog) && /RESUMED night/.test(nightLog), "night.log records the automatic restart"],
      [/\(automatic restart\) \| crew process exited .* restarted automatically .* 1 attempt\(s\) repeated/.test(report), "the night report records the automatic restart"]
    ];
    const lines = [
      ...nightLog.split("\n").filter((text) => /crew process exited|RESUMED|automatic restart/.test(text)),
      ...report.split("\n").filter((text) => text.includes("(automatic restart)"))
    ];
    return { pass: checks.every(([ok]) => ok), failures: checks.filter(([ok]) => !ok).map(([, what]) => what), checks, lines };
  } finally {
    await services.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { pass, checks = [], failures, lines } = await runDemo();
  console.log("\nWhat the night log and the night report say:");
  for (const text of lines) console.log(`  ${text}`);
  console.log("");
  for (const [ok, what] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (checks.length === 0) for (const what of failures) console.log(`FAIL ${what}`);
  console.log(pass ? "\nPASS" : "\nFAIL");
  process.exitCode = pass ? 0 : 1;
}
