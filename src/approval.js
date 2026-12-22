import { NO_LESSONS, rejectedLesson } from "./lessons.js";
import { count } from "./markdown.js";

const isAwaiting = ({ status }) => status === "awaiting_approval";

/** The fix branch of a finding that waits for approval, with all the findings a decision on its pull request covers. */
function awaitingBranch(store, id) {
  const finding = store.get(id);
  if (finding === undefined) throw new Error(`There is no finding ${id}`);
  if (!isAwaiting(finding))
    throw new Error(
      `${id} is ${finding.status}. Only findings in awaiting_approval can be approved or rejected.`,
    );
  const members = store.members(finding.branch);
  return {
    row: store.fixBranch(finding.branch),
    members,
    held: members.filter(isAwaiting),
  };
}

/** Why the pull request can't be merged as it was when its gate passed, or undefined if it can. */
async function obstacle({ sonar }, row, pull) {
  const label = `PR #${pull.number}`;
  if (pull.state === "closed")
    return `${label} was closed without being merged`;
  if (pull.head.sha !== row.head_sha)
    return `${label} has commits the crew didn't push. Review and merge it on GitHub instead`;
  if (pull.mergeable_state === "dirty") return `${label} has merge conflicts`;
  const { result, reason } = await sonar.pullRequestGate(
    pull.number,
    row.head_sha,
  );
  if (result === "PASS") return undefined;
  return `the quality gate of ${label} doesn't pass for the crew's commit: ${reason ?? result}`;
}

/**
 * Merges the pull request of a finding that waits for approval, if it's still what the gate passed. All fixes in it are
 * approved together. A crash after the merge is safe: the next run of this or of the Gatekeeper sees that it's merged.
 */
export async function approveFix({ store, github, sonar }, id) {
  const { row, members, held } = awaitingBranch(store, id);
  const busy = members.find(({ status }) =>
    ["retry", "in_progress", "pending_gate"].includes(status),
  );
  if (busy !== undefined)
    throw new Error(
      `PR #${row.pr_number} is still being worked on: ${busy.id} is ${busy.status}`,
    );
  const pull = await github.getPullRequest(row.pr_number);
  if (!pull.merged) {
    const reason = await obstacle({ sonar }, row, pull);
    if (reason !== undefined) throw new Error(`Not merged: ${reason}.`);
    // GitHub refuses this if the head has moved since the check above.
    await github.mergePullRequest(row.pr_number, row.head_sha);
  }
  // Read again: a running Gatekeeper may have seen the merge first...
  const left = store.members(row.branch).filter(isAwaiting);
  store.transitionAll(left, "done", {
    note: pull.merged
      ? `PR #${row.pr_number} was approved and merged by a reviewer`
      : `approved by a person, PR #${row.pr_number} merged`,
  });
  return `PR #${row.pr_number} is merged, with ${count(held.length, "fix", "fixes")}`;
}

/** Leaves the pull request of a finding to a person. The reason is what Tirion gets to correct if it's requeued. */
export async function rejectFix({ store, lessons = NO_LESSONS }, id, reason) {
  const { row, held } = awaitingBranch(store, id);
  const why = reason || "no reason given";
  for (const finding of held)
    await lessons.record(finding, {
      key: `rejected:${finding.id}:${finding.attempt}`,
      event: "PR rejected",
      text: rejectedLesson(why),
    });
  store.transitionAll(held, "needs_human", {
    note: `rejected by a person: ${why}`,
    branchPatch: { failure_context: `A reviewer rejected this fix: ${why}` },
  });
  return `PR #${row.pr_number} was rejected, with ${count(held.length, "fix", "fixes")}. It's still open on GitHub`;
}
