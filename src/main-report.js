import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { replaceFile } from "./log.js";
import { prose, renderMainReport } from "./markdown.js";
import { pathOf } from "./problems.js";
import { highestSeverity } from "./risk.js";

const CHECKS = [
  ["pull_sonar_issues", "SonarQube Cloud issues"],
  ["pull_sonar_hotspots", "SonarQube Cloud security hotspots"],
  ["review_codebase", "Tirion's review of the code"],
  ["detect_flaky_tests", "Flaky tests"],
  ["scan_ports", "Port scan"]
];

/**
 * Writes reports/main.md: every problem found in the base branch, and what became of it. It only reads the
 * store, so it can be rewritten whenever an agent finishes. Does nothing before the first scan.
 */
export function writeMainReport({ config, store }) {
  if (store.getScanState("last_run") === undefined) return;
  mkdirSync(config.reportsDir, { recursive: true });
  const report = renderMainReport({
    repository: config.github.repository || config.repoPath || config.sonar.projectKey,
    branch: config.baseBranch,
    scannedAt: store.getScanState("last_run").at,
    at: new Date().toISOString(),
    checks: readChecks(store),
    ...collectProblems(store)
  });
  replaceFile(join(config.reportsDir, "main.md"), report);
}

/** How far each check of the base branch got, as { name, complete, skipped, note }. */
export const readChecks = (store) =>
  CHECKS.map(([id, name]) => ({ name, ...(store.getScanState(`check_${id}`) ?? { complete: false, note: "hasn't run yet." }) }));

/** Every finding as a problem to show, with its `finding`, a `status` in words and the `note` of its last change. */
export function collectProblems(store) {
  const open = [];
  const closed = [];
  for (const finding of store.listWithDocs()) {
    const note = store.transitions(finding.id).at(-1).note ?? "no reason recorded";
    const problem = { ...(finding.doc ?? describe(finding)), id: finding.id, finding, note };
    const { status, present, pr_number: pr } = finding;
    const stillFound = present === 1 && finding.checked_at > finding.updated_at;
    if (status === "done" && !stillFound) closed.push({ ...problem, status: `Fixed, PR #${pr} merged` });
    else if (present === 0 && !["in_progress", "pending_gate"].includes(status)) closed.push({ ...problem, status: "No longer found" });
    else open.push({ ...problem, status: statusText(finding, note) });
  }
  return { open, closed };
}

function statusText({ status, pr_number: pr }, note) {
  const inPr = pr === null ? "" : ` in PR #${pr}`;
  switch (status) {
    case "new":
      return "New, not triaged yet";
    case "retry":
      return "Waiting for another fix";
    case "in_progress":
      return "Being fixed";
    case "pending_gate":
      return `Fixed${inPr || " on a branch"}, waiting for the quality gate`;
    case "failed":
      return `The fix failed: ${note}`;
    case "needs_human":
      return `Needs you${inPr}: ${note}`;
    default:
      return `A fix was merged${inPr}, but the latest scan still finds it`;
  }
}

/** A problem built from the finding alone, for findings whose source saved nothing more. */
function describe({ type, detail }) {
  if (type === "flaky_test") {
    return {
      kind: "Flaky test",
      title: `"${detail.name}" passes on some runs and fails on others`,
      where: [detail.file, detail.suite].filter(Boolean).join(", ") || detail.name,
      source: "Repeated test runs",
      sections: [
        ["What's wrong", `With no code change, it passed ${detail.passed} time(s) and failed ${detail.failed} time(s).`],
        ...(detail.failure ? [["How it failed", prose(detail.failure)]] : []),
        ["Why it matters", "A test like this hides real failures, and can fail a build that has nothing wrong with it."]
      ]
    };
  }
  if (type === "attack_surface") {
    const before = detail.previous ? ` It was ${prose(detail.previous)} before.` : "";
    return {
      kind: "Network exposure",
      title: detail.change === "opened" ? `Port ${detail.port} is newly open` : `The service on port ${detail.port} changed`,
      where: `${detail.host}:${detail.port}`,
      source: "Port scan",
      sections: [
        ["What's wrong", `The port answers as ${prose(detail.service)}.${before}`],
        ["Why it matters", "Every reachable service can be attacked. Close or restrict the port unless it's meant to be open."]
      ]
    };
  }
  return {
    kind: "Sonar issue",
    severity: highestSeverity(detail),
    title: detail.message ?? detail.title,
    file: detail.file ?? (detail.component && pathOf(detail.component)),
    line: detail.line,
    source: type === "code_bug" ? "Tirion" : "SonarQube Cloud",
    rule: detail.rule,
    sections: []
  };
}
