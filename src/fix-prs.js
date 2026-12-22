import { count, line } from "./markdown.js";
import { pathOf } from "./problems.js";
import { fixCostText } from "./cost.js";
import { proofText } from "./proof.js";

// The crew opens one fix pull request per place it checks: one for each pull request with bugs, which merges into
// that pull request's branch, and one for all the bugs that are already in the base branch.

const PREFIX = "nightshift/";

/** A new branch for fixes. The time keeps it apart from earlier branches for the same place. */
export const newBranchName = (sourcePr, now = new Date()) =>
  `${PREFIX}${sourcePr === null ? "main" : `pr-${sourcePr}`}-${now.toISOString().replace(/[-:]|\.\d+/g, "")}`;

/** Whether more fixes may join a branch. Branches from before fixes shared one hold a single fix each. */
export const isShared = (branch) => branch.startsWith(PREFIX);

/** Whether the crew opened this pull request itself. A fork can use any branch name, so the repository counts too. */
export function isCrewPull(pull, repository, store) {
  const { ref, repo } = pull.head;
  return repo?.full_name === repository && (ref.startsWith(PREFIX) || store.get(ref) !== undefined);
}

export const sourceName = (source) => `PR #${source.number} by ${source.author}`;

/** Title and description of a fix PR. They name no vulnerability, because the repository may be public. */
export function describeFixPull({ source, base, members, needsReview, gate, costs = new Map() }) {
  const problems = count(members.length, "problem");
  const place = ({ detail }) => detail.file ?? (detail.component && pathOf(detail.component));
  const about =
    source === undefined
      ? [`- **Refers to:** bugs that are already in \`${base}\`, not to one pull request`]
      : [`- **Refers to:** #${source.number}, ${line(source.title)}`, `- **That pull request was made by:** @${source.author}`];
  return {
    title: source === undefined ? `Fix ${problems} in ${base}` : `Fix ${problems} in PR #${source.number}`,
    body: [
      `The night shift crew found ${problems} and fixed each one in its own commit.`,
      [...about, `- **Merges into:** \`${base}\``].join("\n"),
      "## Fixed here",
      members
        .map((finding) => {
          const notes = [proofText(finding.proof, finding, gate), fixCostText(costs.get(finding.id))].filter(Boolean);
          return `- \`${finding.id}\`${place(finding) ? ` in \`${place(finding)}\`` : ""}${notes.length > 0 ? `: ${notes.join("; ")}` : ""}`;
        })
        .join("\n"),
      needsReview
        ? "At least one of these is high risk, so a person has to review and merge this."
        : "The crew merges this only after the SonarQube Cloud quality gate passes. If SonarQube Cloud doesn't analyse it, a person has to merge it."
    ].join("\n\n")
  };
}

function branchState(members) {
  const has = (...statuses) => members.some(({ status }) => statuses.includes(status));
  if (has("in_progress", "retry")) return "being fixed";
  if (has("pending_gate")) return "waiting for the quality gate";
  if (has("needs_human")) return "needs you";
  if (has("awaiting_approval")) return "waiting for your approval";
  return has("done") ? "merged" : "no longer needed";
}

/** The branches with fixes for one pull request, or for the base branch if `number` is null, with their `members` and `state`. */
export const fixesFor = (store, number) =>
  store
    .fixBranches()
    .filter(({ source_pr: pr }) => pr === number)
    .map((row) => ({ ...row, members: store.members(row.branch) }))
    .filter(({ members }) => members.length > 0)
    .map((row) => ({ ...row, state: branchState(row.members) }));

/** "PR #5 by dev" for a finding in a pull request, undefined for one in the base branch. */
export function originOf(store, { source_pr: number }) {
  if (number === null) return undefined;
  const source = store.source(number);
  return source === undefined ? `PR #${number}` : sourceName(source);
}

/**
 * What the crew checked since `since` and the fix PRs that came of it, as { source, problems, fixes }. `source` is
 * undefined for the base branch. Places from earlier nights are included while a fix for them is unfinished.
 */
export function checkedPlaces(store, since) {
  const forSource = (number) =>
    fixesFor(store, number).filter(({ members }) => members.some(({ status, updated_at: at }) => !["done", "dropped"].includes(status) || at >= since));
  const places = store
    .sources()
    .map((source) => ({ source, problems: source.report.problems.length, fixes: forSource(source.number) }))
    .filter(({ source, fixes: own }) => source.checked_at >= since || own.length > 0);
  const inBase = forSource(null);
  if (inBase.length > 0) places.push({ source: undefined, problems: inBase.reduce((total, { members }) => total + members.length, 0), fixes: inBase });
  return places;
}

/** One sentence per checked pull request, for the Scanner's step in Omega's run record. */
export function describeChecked(places) {
  const pulls = places.filter(({ source }) => source !== undefined);
  if (pulls.length === 0) return "No pull request to check.";
  return `Checked ${pulls.map(({ source, problems }) => `${sourceName(source)} (${count(problems, "problem")})`).join(", ")}.`;
}

/** The same for the Gatekeeper: each fix PR, what it refers to and how far it got. */
export function describeFixes(places) {
  const opened = places.flatMap(({ source, fixes }) =>
    fixes.filter(({ pr_number: pr }) => pr !== null).map(({ pr_number: pr, state }) => `PR #${pr} fixes ${source === undefined ? "the base branch" : sourceName(source)}: ${state}.`)
  );
  return opened.join(" ");
}

export const pullLink = (number, url) => (url ? `[#${number}](${url})` : `#${number}`);

export function placesTable(places, baseBranch) {
  const rows = places.map(({ source, problems, fixes }) => {
    const checked = source === undefined ? `Bugs already in \`${baseBranch}\`` : `PR ${pullLink(source.number, source.url)}: ${line(source.title)}`;
    const pulls = fixes.map(({ pr_number: pr, pr_url: url }) => (pr === null ? "not opened yet" : pullLink(pr, url))).join(", ");
    return `| ${checked} | ${source === undefined ? "-" : line(source.author)} | ${problems} | ${pulls || "none"} | ${fixes.map(({ state }) => state).join(", ") || "-"} |`;
  });
  return ["| Checked | Made by | Problems | Fix PR | Fix status |", "|---|---|---|---|---|", ...rows].join("\n");
}
