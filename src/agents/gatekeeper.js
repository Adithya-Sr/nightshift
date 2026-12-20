import { setTimeout as sleep } from "node:timers/promises";
import { count } from "../markdown.js";
import { crewAgent } from "../omega.js";
import { GATE_PASSED_NOTE, riskReasons } from "../risk.js";

/**
 * Polls each `pending_gate` finding's PR until every gate settles, a finding needs the Fixer again, or
 * nothing has moved for GATE_WAIT_MINUTES. Findings still waiting then are picked up by the next night.
 */
export function createGatekeeper({ config, store, sonar, github, log }) {
  const startedAt = Date.now();

  const needsHuman = (finding, reason, patch = {}) => {
    store.transition(finding, "needs_human", { patch, note: reason });
    log(`gatekeeper: ${finding.id} needs a human: ${reason}`);
  };

  // Checked again here, so a finding claimed before the rule existed or was tightened isn't merged either.
  // GUARDRAILS=FALSE lifts this, but never the quality gate.
  const needsReview = (finding) => config.guardrails && (finding.risk === "high" || riskReasons(finding, config.risk).length > 0);

  // Finds or opens the PR and saves its number. A crash between the two is safe: the next poll finds it.
  const ensurePullRequest = async (finding) => {
    if (finding.pr_number !== null) return finding;
    const pull =
      (await github.findPullRequest(finding.branch, config.baseBranch, finding.head_sha)) ??
      (await github.createPullRequest({
        branch: finding.branch,
        base: config.baseBranch,
        title: `Fix ${finding.id}`,
        body: `Automated fix for night shift finding \`${finding.id}\`. ${
          needsReview(finding) ? "It is high risk, so a person has to review and merge it." : "It merges only after the SonarQube Cloud quality gate passes."
        }`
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
      if (needsReview(finding)) return needsHuman(finding, `${GATE_PASSED_NOTE}: review and merge ${label} yourself`, { risk: "high" });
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

  const pollAll = async () => {
    const errors = [];
    for (const finding of store.list("pending_gate")) {
      try {
        await poll(finding);
      } catch (error) {
        // The finding stays pending_gate, and the next poll tries again.
        errors.push(`${finding.id}: ${error.message}`);
        log(`gatekeeper: ${finding.id} poll failed: ${error.message}`);
      }
    }
    return errors;
  };

  const lastProgress = () =>
    Math.max(startedAt, Date.parse(store.getScanState("last_run")?.at ?? 0), Date.parse(store.lastTransitionAt() ?? 0));

  const toFixer = (errors, findings, reason) => ({ errors, handoff: { agent: "fixer", reason, payload: { findings } } });

  return crewAgent({
    id: "gatekeeper",
    name: "Gatekeeper",
    instructions: "Merge findings that pass the quality gate. Hand failed ones back to the Fixer, or leave them for a human.",
    handoffs: ["fixer"],
    steps: [
      {
        id: "poll_pending_gates",
        description: "Check the quality gate of every pending finding, then merge, retry or escalate.",
        run: async () => {
          for (;;) {
            const errors = await pollAll();
            const toRetry = store.list("new", "retry").length;
            if (toRetry > 0) return toFixer(errors, toRetry, `${count(toRetry, "finding")} to fix again`);
            const open = store.list("in_progress", "pending_gate");
            if (open.length === 0) return { errors, summary: "Every fix it was waiting for is settled." };
            if (Date.now() - lastProgress() >= config.waitMs) {
              log(`gatekeeper: stopping with ${open.length} finding(s) still open; the next night resumes them`);
              return { errors, summary: `Stopped waiting with ${count(open.length, "finding")} still open. The next night resumes.` };
            }
            await sleep(config.pollMs);
            const interrupted = store.list("in_progress").length;
            if (interrupted > 0) return toFixer(errors, interrupted, `${count(interrupted, "interrupted fix", "interrupted fixes")} to resume`);
          }
        }
      }
    ]
  });
}
