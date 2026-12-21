import { shorten } from "./failure.js";
import { pullLink } from "./fix-prs.js";
import { cell, count, line, table } from "./markdown.js";

const GATE_FAILED = /^gate failed \([^)]*\): /;

/** Only the conditions of a failed gate, from the note that also lists the open issues. */
export function failedConditions(note) {
  const lines = note.replace(GATE_FAILED, "").split("\n").map((text) => text.trim()).filter(Boolean);
  const issues = lines.indexOf("Open issues on the PR:");
  const conditions = (issues === -1 ? lines : lines.slice(0, issues)).filter((text) => text !== "Failed conditions:");
  return conditions.join("; ") || "SonarQube Cloud didn't say which";
}

function reasonOf({ note }) {
  const failed = GATE_FAILED.exec(note);
  return line(shorten(failed === null ? note : `${failed[0]}${failedConditions(note)}`));
}

/**
 * What someone wants to know in the morning, as Markdown. "Merged", "Gate failed" and "Failed fixes" cover this night's
 * `transitions`. What waits for a person is everything that waits now, because earlier nights leave work behind too.
 */
export function morningSections({ store, transitions, open, closed }) {
  const problems = new Map([...open, ...closed].map((problem) => [problem.id, problem]));
  const pull = ({ finding }) => (finding.pr_number === null ? "-" : pullLink(finding.pr_number, store.fixBranch(finding.branch)?.pr_url));
  const basics = (problem) => [`\`${problem.id}\``, line(problem.title), cell(problem)];
  const having = (status) => open.filter(({ finding }) => finding.status === status);
  /** The problems that reached a status tonight and still have it. */
  const reached = (status) => {
    const ids = new Set(transitions.filter(({ to_status: to }) => to === status).map(({ finding_id: id }) => id));
    return [...ids].map((id) => problems.get(id)).filter(({ finding }) => finding.status === status);
  };
  const section = (title, head, rows) => [`## ${title}`, rows.length === 0 ? "None." : table(head, rows)];

  const approvals = [...Map.groupBy(having("awaiting_approval"), ({ finding }) => finding.branch).values()];
  const sentBack = transitions.filter(({ to_status: to, note }) => to === "retry" && GATE_FAILED.test(note ?? ""));
  return [
    ...section("Merged", ["Finding", "Problem", "Where", "Pull request"], reached("done").map((problem) => [...basics(problem), pull(problem)])),
    ...section(
      "Waiting for your approval",
      ["Pull request", "Fixes", "To merge it"],
      approvals.map((fixes) => [pull(fixes[0]), `${count(fixes.length, "fix", "fixes")}: ${fixes.map(({ title }) => line(title)).join("; ")}`, `\`npm run approve -- ${fixes[0].id}\``])
    ),
    ...section(
      "Gate failed, sent back for another attempt",
      ["Finding", "Problem", "Where", "Pull request", "Failed conditions"],
      sentBack.map(({ finding_id: id, note }) => [...basics(problems.get(id)), pull(problems.get(id)), line(failedConditions(note))])
    ),
    ...section("Needs you", ["Finding", "Problem", "Where", "Pull request", "Why"], having("needs_human").map((problem) => [...basics(problem), pull(problem), reasonOf(problem)])),
    ...section("Failed fixes", ["Finding", "Problem", "Where", "Why"], reached("failed").map((problem) => [...basics(problem), reasonOf(problem)]))
  ];
}
