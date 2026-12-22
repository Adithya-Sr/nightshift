import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { costSection, costValue } from "./cost.js";
import { originOf } from "./fix-prs.js";
import { replaceFile } from "./log.js";
import { prose, renderMainReport } from "./markdown.js";
import { pathOf } from "./problems.js";
import { withProof } from "./proof.js";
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
  const { open, closed } = collectProblems(store);
  const inBase = ({ finding }) => finding.source_pr === null; // Bugs in pull requests have their own reports.
  const report = renderMainReport({
    repository: config.github.repository || config.repoPath || config.sonar.projectKey,
    branch: config.baseBranch,
    scannedAt: store.getScanState("last_run").at,
    at: new Date().toISOString(),
    checks: readChecks(store),
    open: open.filter(inBase),
    closed: closed.filter(inBase),
    cost: costSection(costValue({ store, value: config.value, since: latestNightStart(store) }), config.value, "Latest night")
  });
  replaceFile(join(config.reportsDir, "main.md"), report);
}

/** When the latest night started, if one has run. */
function latestNightStart(store) {
  const night = store.getScanState("latest_night");
  return night ? store.getScanState(`night:${night}`)?.startedAt : undefined;
}

/** How far each check of the base branch got, as { name, complete, skipped, note }. */
export const readChecks = (store) =>
  CHECKS.map(([id, name]) => ({ name, ...(store.getScanState(`check_${id}`) ?? { complete: false, note: "hasn't run yet." }) }));

/**
 * Every finding as a problem to show, with its `finding`, a `status` in words, the `note` of its last change, and
 * the `origin` of a bug that is in a pull request.
 */
export function collectProblems(store) {
  const open = [];
  const closed = [];
  for (const finding of store.listWithDocs()) {
    const note = store.transitions(finding.id).at(-1).note ?? "no reason recorded";
    const shown = withProof(finding.doc ?? describe(finding), finding, store.getPoll(finding)?.last_result);
    const problem = { ...shown, id: finding.id, finding, note, origin: originOf(store, finding) };
    const { status, present, pr_number: pr } = finding;
    const stillFound = present === 1 && finding.checked_at > finding.updated_at;
    if (status === "dropped") closed.push({ ...problem, status: statusText(finding, note) });
    else if (status === "done" && !stillFound) closed.push({ ...problem, status: `Fixed, PR #${pr} merged` });
    else if (present === 0 && !["in_progress", "pending_gate", "awaiting_approval"].includes(status)) closed.push({ ...problem, status: "No longer found" });
    else if (status === "done") open.push({ ...problem, status: `A fix was merged${pr === null ? "" : ` in PR #${pr}`}, but the latest scan still finds it` });
    else open.push({ ...problem, status: statusText(finding, note) });
  }
  return { open, closed };
}

export function statusText({ id, status, pr_number: pr }, note) {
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
    case "awaiting_approval":
      return `Waiting for your approval${inPr}: npm run approve -- ${id}`;
    case "needs_human":
      return `Needs you${inPr}: ${note}`;
    case "dropped":
      return `No longer needed: ${note}`;
    case "done":
      return `Fixed${inPr}, which was merged`;
    default:
      throw new Error(`There is no text for the status ${status}`);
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
