import { EDITS_BLOCKED, NO_CHANGES } from "./failure.js";
import { placesTable } from "./fix-prs.js";
import { NOT_REPRODUCED } from "./proof.js";
import { byImportance, cell, count, line, place, whatWasChecked } from "./markdown.js";

const MAX_REASON = 300;

const short = (text) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return line(flat.length > MAX_REASON ? `${flat.slice(0, MAX_REASON)}...` : flat);
};
const requeueCommand = (problems) => `\`\`\`powershell\nnpm run requeue -- ${problems.map(({ id }) => id).join(" ")}\nnpm run night\n\`\`\``;
const item = (problem, reason) => `- [ ] ${line(problem.title).replace(/\.$/, "")}, ${place(problem)}${problem.origin ? ` in ${line(problem.origin)}` : ""} (\`${problem.id}\`)${reason ? `: ${short(reason)}` : ""}`;
const list = (problems, reasonOf = () => undefined) => problems.map((problem) => item(problem, reasonOf(problem))).join("\n");

/** How many findings reached a status during the night. */
export const reached = (transitions, status) => new Set(transitions.filter(({ to_status: to }) => to === status).map(({ finding_id: id }) => id)).size;

/** What a person has to do, most useful first, as [title, ...markdown]. Problems with one cause are one task. */
export function buildTasks({ open, errors, running }) {
  const pullsOf = (problems) => [...Map.groupBy(problems, ({ finding }) => finding.pr_number)];
  const having = (...statuses) => byImportance(open.filter(({ finding }) => statuses.includes(finding.status)));
  const reason = ({ note }) => note.replace(/^triage: high risk, /, "");
  const tasks = [];
  const add = (problems, title, ...body) => {
    if (problems.length > 0) tasks.push([title(problems.length), ...body]);
  };

  add(errors, (n) => `Fix ${count(n, "error")} that stopped part of the work`, errors.map((error) => `- [ ] ${short(error)}`).join("\n"), "Then run `npm run night` again.");

  const approvals = pullsOf(having("awaiting_approval"));
  add(
    approvals,
    (n) => `Approve or reject ${count(n, "pull request")}`,
    approvals.map(([number, fixed]) => `- [ ] PR #${number}, ${count(fixed.length, "fix", "fixes")} for ${line(fixed[0].origin ?? "the base branch")}: \`npm run approve -- ${fixed[0].id}\``).join("\n"),
    "The quality gate passed, but at least one fix in each is high risk. Read the changes first. Merging on GitHub works too. To turn one down: `npm run reject -- <id> \"why\"`."
  );

  const failed = having("failed");
  // Nights before the crew saved Tirion's explanation left only NO_CHANGES behind.
  const isBlocked = ({ note }) => note.startsWith(EDITS_BLOCKED) || note === NO_CHANGES;
  const blocked = failed.filter(isBlocked);
  const certain = blocked.some(({ note }) => note.startsWith(EDITS_BLOCKED));
  add(
    blocked,
    (n) => `Let Tirion edit files, then retry ${count(n, "fix", "fixes")}`,
    certain
      ? "Tirion wasn't allowed to change files without a person approving it, so these fixes failed."
      : "Tirion changed nothing and the reason wasn't saved. The usual cause is that it may not change files without a person approving it.",
    "Set `TIRION_ACCESS=workspace` in `.env`, then send them back to the Fixer:",
    requeueCommand(blocked),
    list(blocked)
  );
  const otherFailed = failed.filter((problem) => !isBlocked(problem));
  add(otherFailed, (n) => `Look at ${count(n, "failed fix", "failed fixes")}`, list(otherFailed, reason), "Fix them yourself, or retry after removing the cause:", requeueCommand(otherFailed));

  const human = having("needs_human");
  const pulls = pullsOf(human.filter(({ finding }) => finding.pr_number !== null));
  add(
    pulls,
    (n) => `Review ${count(n, "pull request")} with fixes`,
    pulls.map(([number, fixed]) => `- [ ] PR #${number}, ${count(fixed.length, "fix", "fixes")} for ${line(fixed[0].origin ?? "the base branch")}: ${short(reason(fixed[0]))}`).join("\n")
  );
  const isUnreproduced = ({ note }) => note.startsWith(NOT_REPRODUCED);
  const unreproduced = human.filter(isUnreproduced);
  add(
    unreproduced,
    (n) => `Check ${count(n, "finding")} that no test could reproduce`,
    "Tirion couldn't write a test that fails before its fix, so the crew pushed nothing. The finding may be wrong. If it's real, fix it yourself or send it back:",
    requeueCommand(unreproduced),
    list(unreproduced, ({ finding }) => finding.proof?.reason)
  );
  const risky = human.filter((problem) => problem.finding.pr_number === null && !isUnreproduced(problem));
  add(
    risky,
    (n) => `Decide on ${count(n, "risky problem")}`,
    "The crew doesn't fix these by itself. `reports/main.md` explains each one. Fix it yourself, or have Tirion prepare a pull request for you to review: `npm run requeue -- <id>`, then `npm run night`. To let the crew fix and merge all of them without you, set `GUARDRAILS=FALSE` in `.env`.",
    list(risky, reason)
  );

  const undone = having("done");
  add(undone, (n) => `Check ${count(n, "merged fix", "merged fixes")} that didn't work`, "The latest scan still finds these.", list(undone));
  if (!running) {
    const pending = having("pending_gate");
    add(pending, (n) => `Check why ${count(n, "fix", "fixes")} got no quality gate result`, "The next night keeps waiting for them. If that doesn't help, check that SonarQube Cloud analyses the pull request.", list(pending));
    const unfinished = having("new", "retry", "in_progress");
    add(unfinished, (n) => `Run \`npm run night\` to continue with ${count(n, "problem")}`, list(unfinished));
  }
  return tasks;
}

/** What happened to each finding during the night, in the order the findings were first touched. */
function changesTable(transitions, problems) {
  const byFinding = Map.groupBy(transitions, ({ finding_id: id }) => id);
  const rows = [...byFinding].map(([id, steps]) => {
    const problem = problems.find((item) => item.id === id);
    const path = [steps[0].from_status, ...steps.map(({ to_status: to }) => to)].filter(Boolean).join(" → ");
    return `| \`${id}\` | ${line(problem.title)} | ${cell(problem)}${problem.origin ? ` in ${line(problem.origin)}` : ""} | ${path} | ${short(steps.at(-1).note ?? "")} |`;
  });
  return ["| Finding | Problem | Where | What happened | Last note |", "|---|---|---|---|---|", ...rows].join("\n");
}

/**
 * runs/<night>/summary.md. "What happened" covers only this night's `transitions`. "What to do" covers everything
 * that is open now, because a problem left from an earlier night still needs someone.
 */
export function renderNightSummary({ night, running, startedAt, at, agents, transitions, open, closed, errors, checks, places, baseBranch }) {
  const failedAgent = !running && agents.at(-1)?.endsWith(" failed");
  const state = running ? "Not finished" : failedAgent ? "Stopped, because an agent failed" : "Finished";
  const tasks = buildTasks({ open, errors, running });
  const isAwaiting = ({ finding }) => finding.status === "awaiting_approval";

  const parts = [
    `# Summary of ${night}`,
    [`- **Status:** ${state}`, `- **Started:** ${startedAt}`, `- **${running ? "Updated" : "Ended"}:** ${at}`, `- **Agents:** ${agents.join(" → ")}`].join("\n")
  ];
  if (running) parts.push("> This night is still running, or it was interrupted. If the crew isn't running, `npm run night` continues it.");

  parts.push(
    "## Result",
    [
      "| This night | Problems |",
      "|---|---|",
      `| Newly found | ${reached(transitions, "new")} |`,
      `| Fixed and merged | ${reached(transitions, "done")} |`,
      `| Fix failed | ${reached(transitions, "failed")} |`,
      `| Sent to you | ${reached(transitions, "needs_human")} |`,
      `| Waiting for your approval now | ${open.filter(isAwaiting).length} |`,
      `| **Open now, from all nights** | **${open.filter((problem) => !isAwaiting(problem)).length}** |`
    ].join("\n")
  );
  if (places.length > 0) parts.push("## Pull requests", placesTable(places, baseBranch));
  parts.push("## What to do");
  if (tasks.length === 0) parts.push(running ? "Nothing so far." : "Nothing. No problem needs you.");
  for (const [index, [title, ...body]] of tasks.entries()) parts.push(`### ${index + 1}. ${title}`, ...body);

  parts.push("## What happened", transitions.length === 0 ? "No finding changed." : changesTable(transitions, [...open, ...closed]));
  parts.push(...whatWasChecked(checks));
  parts.push("## Logs", "- [night.log](night.log): one line per event, with a heartbeat every 10 minutes\n- [run.log](run.log): everything the crew printed\n- [findings](findings): the changes to each finding this night");
  return `${parts.join("\n\n")}\n`;
}
