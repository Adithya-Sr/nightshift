import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { SEVERITIES } from "./risk.js";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const DEFAULT_PORTS =
  "1-1024,1433,1521,2375,3000,3306,3389,5000,5432,5672,5900,5984,6379,8000,8080,8443,8888,9000,9200,11211,27017";

const DEFAULT_RISK_PATHS =
  "auth,login,passw,credential,permission,session,token,secret,security,crypt,cipher,jwt,certificate,config,settings,.env,docker,.yml,.yaml,.tf";

// What each agent can't run without. The Scanner checks its sources itself and reports the ones it skips.
const REQUIRED = {
  scanner: [],
  fixer: ["TARGET_REPO_PATH"],
  gatekeeper: ["SONAR_TOKEN", "SONAR_PROJECT_KEY", "GITHUB_TOKEN", "GITHUB_REPOSITORY"],
  reports: ["TARGET_REPO_PATH", "GITHUB_TOKEN", "GITHUB_REPOSITORY"]
};

export function loadConfig(env = process.env) {
  const envFile = join(ROOT, ".env");
  if (env === process.env && existsSync(envFile)) loadEnvFile(envFile);

  const text = (name, fallback = "") => env[name]?.trim() || fallback;
  const positive = (name, fallback) => {
    const value = Number(text(name, String(fallback)));
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
    return value;
  };
  const retryLimit = positive("RETRY_LIMIT", 2);
  if (!Number.isInteger(retryLimit)) throw new Error("RETRY_LIMIT must be a whole number");
  const mergeMethod = text("MERGE_METHOD", "squash");
  if (!["merge", "squash", "rebase"].includes(mergeMethod)) throw new Error("MERGE_METHOD must be merge, squash or rebase");
  const repository = text("GITHUB_REPOSITORY");
  if (repository && !/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("GITHUB_REPOSITORY must look like owner/name");
  const nightlyAt = text("NIGHTLY_AT", "02:00");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(nightlyAt)) throw new Error("NIGHTLY_AT must be a 24-hour UTC time such as 02:00");
  const nightHours = Number(text("NIGHT_HOURS", "0"));
  if (!Number.isFinite(nightHours) || nightHours < 0 || nightHours > 23) throw new Error("NIGHT_HOURS must be a number from 0 to 23");
  const guardrails = text("GUARDRAILS", "TRUE").toUpperCase();
  if (!["TRUE", "FALSE"].includes(guardrails)) throw new Error("GUARDRAILS must be TRUE or FALSE");
  const restartDelay = Number(text("RESTART_DELAY_SECONDS", "5"));
  if (!Number.isFinite(restartDelay) || restartDelay < 0) throw new Error("RESTART_DELAY_SECONDS must be 0 or more");
  const maxRestarts = Number(text("MAX_RESTARTS_PER_NIGHT", "20"));
  if (!Number.isInteger(maxRestarts) || maxRestarts < 0) throw new Error("MAX_RESTARTS_PER_NIGHT must be a whole number");
  const atLeastZero = (name, fallback) => {
    const value = Number(text(name, String(fallback)));
    if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be 0 or more`);
    return value;
  };
  const currency = text("CURRENCY", "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("CURRENCY must be a three-letter code such as USD or EUR");
  const proofTests = text("PROOF_TESTS", "TRUE").toUpperCase();
  if (!["TRUE", "FALSE"].includes(proofTests)) throw new Error("PROOF_TESTS must be TRUE or FALSE");
  const riskSeverity = text("RISK_SEVERITY", "CRITICAL").toUpperCase();
  if (!SEVERITIES.includes(riskSeverity)) throw new Error(`RISK_SEVERITY must be one of ${SEVERITIES.join(", ")}`);
  const reviewRuns = Number(text("CODE_REVIEW_RUNS", "10"));
  if (!Number.isInteger(reviewRuns) || reviewRuns < 0) throw new Error("CODE_REVIEW_RUNS must be a whole number, or 0 to turn the review off");
  const home = resolve(ROOT, text("NIGHTSHIFT_HOME", ROOT));
  const repoPath = text("TARGET_REPO_PATH");

  return {
    dataDir: join(home, ".nightshift"),
    runsDir: join(home, "runs"),
    reportsDir: join(home, "reports"),
    omegaReportsDir: join(home, "omega-reports"),
    repoPath: repoPath && resolve(ROOT, repoPath),
    baseBranch: text("BASE_BRANCH", "main"),
    nightlyAt,
    nightMs: nightHours * 3_600_000,
    scanIntervalMs: positive("SCAN_INTERVAL_MINUTES", 60) * 60_000,
    guardrails: guardrails === "TRUE",
    proofTests: proofTests === "TRUE",
    value: { hoursPerFix: atLeastZero("HOURS_SAVED_PER_FIX", 1.5), hourlyCost: atLeastZero("ENGINEER_HOURLY_COST", 60), currency },
    restartDelayMs: restartDelay * 1000,
    maxRestarts,
    reviewRuns,
    retryLimit,
    pollMs: positive("GATE_POLL_SECONDS", 30) * 1000,
    waitMs: positive("GATE_WAIT_MINUTES", 30) * 60_000,
    risk: {
      severity: riskSeverity,
      paths: text("RISK_PATHS", DEFAULT_RISK_PATHS).toLowerCase().split(",").map((part) => part.trim()).filter(Boolean)
    },
    sonar: {
      url: text("SONAR_HOST_URL", "https://sonarcloud.io").replace(/\/+$/, ""),
      token: text("SONAR_TOKEN"),
      projectKey: text("SONAR_PROJECT_KEY"),
      issueTypes: text("SONAR_ISSUE_TYPES", "VULNERABILITY")
    },
    github: {
      url: text("GITHUB_API_URL", "https://api.github.com").replace(/\/+$/, ""),
      token: text("GITHUB_TOKEN"),
      repository,
      mergeMethod
    },
    tests: {
      command: text("TEST_COMMAND", "node --test --test-reporter=junit --test-reporter-destination={report}"),
      setupCommand: text("TEST_SETUP_COMMAND"),
      timeoutMs: positive("TEST_TIMEOUT_MINUTES", 15) * 60_000,
      runs: 5
    },
    tirion: {
      bin: text("TIRION_BIN", "tirion"),
      // Without guardrails nobody is there to approve an edit, so a Tirion that asks first could fix nothing.
      access: text("TIRION_ACCESS", guardrails === "TRUE" ? "" : "workspace"),
      allowNetwork: text("TIRION_ALLOW_NETWORK").split(",").map((host) => host.trim()).filter(Boolean),
      timeoutSeconds: Math.ceil(positive("TIRION_TIMEOUT_MINUTES", 15) * 60)
    },
    scan: {
      host: text("SCAN_TARGET_HOST"),
      ports: parsePorts(text("SCAN_PORTS", DEFAULT_PORTS)),
      timeoutMs: positive("SCAN_TIMEOUT_MS", 1000)
    }
  };
}

export function requireFor(agents, env = process.env) {
  const missing = agents.flatMap((agent) => REQUIRED[agent]).filter((name) => !env[name]?.trim());
  if (missing.length > 0) throw new Error(`Missing settings: ${missing.join(", ")}. See .env.example.`);
}

export function parsePorts(spec) {
  const ports = new Set();
  for (const part of spec.split(",").map((item) => item.trim()).filter(Boolean)) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part);
    const first = Number(match?.[1]);
    const last = Number(match?.[2] ?? match?.[1]);
    if (!match || first < 1 || last > 65535 || first > last) throw new Error(`SCAN_PORTS: "${part}" isn't a port or a range`);
    for (let port = first; port <= last; port += 1) ports.add(port);
  }
  if (ports.size === 0) throw new Error("SCAN_PORTS names no ports");
  return [...ports].sort((a, b) => a - b);
}
