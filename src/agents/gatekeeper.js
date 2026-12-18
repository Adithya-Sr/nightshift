import { runAgent } from "../workflow.js";

/** Polls each `pending_gate` finding's PR once. The crew calls it repeatedly until the gates settle. */
export async function runGatekeeper({ config, store, sonar, github, log }) {
  const errors = [];

  const needsHuman = (finding, reason) => {
    store.transition(finding, "needs_human", { note: reason });
    log(`gatekeeper: ${finding.id} needs a human: ${reason}`);
  };

  // Finds or opens the PR and saves its number. A crash between the two is safe: the next poll finds it.
  const ensurePullRequest = async (finding) => {
    if (finding.pr_number !== null) return finding;
    const pull =
      (await github.findPullRequest(finding.branch, config.baseBranch, finding.head_sha)) ??
      (await github.createPullRequest({
        branch: finding.branch,
        base: config.baseBranch,
        title: `Fix ${finding.id}`,
        body: `Automated fix for night shift finding \`${finding.id}\`. It merges only after the SonarQube Cloud quality gate passes.`
      }));
    return store.update(finding.id, { pr_number: pull.number });
  };

  const poll = async (pending) => {
    // Saved before any request, so a restart knows which branch and attempt it was polling.
    store.savePoll(pending, store.getPoll(pending)?.last_result ?? "WAITING");
    const finding = await ensurePullRequest(pending);
    const pull = await github.getPullRequest(finding.pr_number);
    const label = `PR #${pull.number}`;

    if (pull.merged) {
      // Either we merged it and died before saving that, or a person merged it.
      if (pull.head.sha !== finding.head_sha) return needsHuman(finding, `${label} was merged at a commit the crew didn't push`);
      const ours = store.getPoll(finding).last_result === "PASS";
      store.transition(finding, "done", { note: ours ? `${label} merged after the gate passed` : `${label} was merged outside the crew` });
      return;
    }
    if (pull.state === "closed") return needsHuman(finding, `${label} was closed without being merged`);
    if (pull.head.sha !== finding.head_sha) {
      // GitHub can take a moment to show a push. Anything but the previous tip is someone else's commit.
      if (pull.head.sha === finding.base_sha) return log(`gatekeeper: ${finding.id} waiting for GitHub to show the new commit`);
      return needsHuman(finding, `${label} has commits the crew didn't push`);
    }

    const gate = await sonar.pullRequestGate(pull.number, finding.head_sha);
    store.savePoll(finding, gate.result);
    if (gate.result === "PASS") {
      if (pull.mergeable_state === "dirty") return needsHuman(finding, `the gate passed, but ${label} has merge conflicts`);
      await github.mergePullRequest(pull.number, finding.head_sha);
      store.transition(finding, "done", { note: `gate passed, ${label} merged` });
      log(`gatekeeper: ${finding.id} passed and was merged`);
    } else if (gate.result === "FAIL") {
      const detail = await sonar.gateFailureDetail(pull.number);
      const failedGates = finding.failed_gates + 1;
      const retry = failedGates < config.retryLimit;
      store.transition(finding, retry ? "retry" : "needs_human", {
        patch: { failed_gates: failedGates, failure_context: detail },
        note: `gate failed (${failedGates} of ${config.retryLimit}): ${detail}`
      });
      log(`gatekeeper: ${finding.id} failed the gate, ${retry ? "sent back to the Fixer" : "needs a human"}`);
    } else {
      log(`gatekeeper: ${finding.id} waiting, ${gate.reason}`);
    }
  };

  await runAgent({
    id: "gatekeeper",
    name: "Gatekeeper",
    steps: [
      {
        id: "poll_pending_gates",
        description: "Check the quality gate of every pending finding, then merge, retry or escalate.",
        run: async () => {
          for (const finding of store.list("pending_gate")) {
            try {
              await poll(finding);
            } catch (error) {
              // The finding stays pending_gate, and the next poll tries again.
              errors.push(`${finding.id}: ${error.message}`);
              log(`gatekeeper: ${finding.id} poll failed: ${error.message}`);
            }
          }
        }
      }
    ]
  });
  return { errors };
}
