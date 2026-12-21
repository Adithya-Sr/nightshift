import { setTimeout as sleep } from "node:timers/promises";
import { checkedPlaces, describeFixPull, describeFixes } from "../fix-prs.js";
import { count } from "../markdown.js";
import { crewAgent } from "../omega.js";
import { pathOf } from "../problems.js";
import { GATE_PASSED_NOTE, riskReasons } from "../risk.js";

/**
 * Opens one pull request per fix branch and polls it until every gate settles, a finding needs the Fixer again, or
 * nothing has moved for GATE_WAIT_MINUTES. Branches still waiting then are picked up by the next night. The gate
 * judges a branch as a whole, so its findings are merged or sent to a person together.
 */
export function createGatekeeper({ config, store, sonar, github, log }) {
  const startedAt = Date.now();

  const needsHuman = (row, pending, reason, branchPatch) => {
    store.transitionAll(pending, "needs_human", { note: reason, branchPatch });
    log(`gatekeeper: ${row.branch} needs a human: ${reason}`);
  };

  // Checked again here, so a finding claimed before the rule existed or was tightened isn't merged either.
  // GUARDRAILS=FALSE lifts this, but never the quality gate.
  const needsReview = (finding) => config.guardrails && (finding.risk === "high" || riskReasons(finding, config.risk).length > 0);

  /** Finds or opens the branch's PR, and keeps its description in step with the fixes it holds. */
  const ensurePullRequest = async (row, members) => {
    if (row.pr_number !== null && row.described === members.length) return row;
    const base = row.base ?? config.baseBranch;
    const text = describeFixPull({
      source: row.source_pr === null ? undefined : store.source(row.source_pr),
      base,
      members,
      needsReview: members.some(needsReview)
    });
    const known = row.pr_number === null ? await github.findPullRequest(row.branch, base, row.head_sha) : { number: row.pr_number, html_url: row.pr_url };
    if (known !== undefined) await github.updatePullRequest(known.number, text);
    // A crash right after opening it is safe: the next poll finds it.
    const pull = known ?? (await github.createPullRequest({ branch: row.branch, base, ...text }));
    if (known === undefined) log(`gatekeeper: opened PR #${pull.number}, ${text.title}`);
    return store.savePullRequest(row.branch, { number: pull.number, url: pull.html_url, described: members.length });
  };

  /** Sends one finding back to correct the branch: one in a file the gate complains about, else the latest. */
  const pickForCorrection = (pending, detail) =>
    pending.find((finding) => {
      const file = finding.detail.file ?? (finding.detail.component && pathOf(finding.detail.component));
      return file && detail.includes(file);
    }) ?? pending.at(-1);

  /** Returns "unanalysed" if SonarQube Cloud has no analysis of the PR at all. */
  const poll = async (found, members, pending) => {
    const savePolls = (result) => {
      for (const finding of pending) store.savePoll({ ...finding, head_sha: found.head_sha }, result ?? store.getPoll(finding)?.last_result ?? "WAITING");
    };
    // Saved before any request, so a restart knows which branch and attempt it was polling.
    savePolls();
    const row = await ensurePullRequest(found, members);
    const pull = await github.getPullRequest(row.pr_number);
    const label = `PR #${pull.number}`;

    if (pull.merged) {
      // Either we merged it and died before saving that, or a person merged it.
      if (pull.head.sha !== row.head_sha) return needsHuman(row, pending, `${label} was merged at a commit the crew didn't push`);
      const ours = store.getPoll(pending[0]).last_result === "PASS";
      store.transitionAll(pending, "done", { note: ours ? `${label} merged after the gate passed` : `${label} was merged outside the crew` });
      return;
    }
    if (pull.state === "closed") return needsHuman(row, pending, `${label} was closed without being merged`);
    if (pull.head.sha !== row.head_sha) {
      // GitHub can take a moment to show a push. Anything but an earlier tip of ours is someone else's commit.
      if (members.some((finding) => [finding.base_sha, finding.head_sha].includes(pull.head.sha))) {
        return log(`gatekeeper: ${label} waiting for GitHub to show the new commit`);
      }
      return needsHuman(row, pending, `${label} has commits the crew didn't push`);
    }

    const gate = await sonar.pullRequestGate(pull.number, row.head_sha);
    savePolls(gate.result);
    if (gate.result === "PASS") {
      if (pull.mergeable_state === "dirty") return needsHuman(row, pending, `the gate passed, but ${label} has merge conflicts`);
      const risky = members.filter(needsReview);
      if (risky.length > 0) {
        for (const { id } of risky) store.update(id, { risk: "high" });
        return needsHuman(row, pending, `${GATE_PASSED_NOTE}: review and merge ${label} yourself`);
      }
      await github.mergePullRequest(pull.number, row.head_sha);
      store.transitionAll(pending, "done", { note: `gate passed, ${label} merged` });
      log(`gatekeeper: ${label} passed and was merged, with ${count(pending.length, "fix", "fixes")}`);
    } else if (gate.result === "FAIL") {
      const detail = await sonar.gateFailureDetail(pull.number);
      const failedGates = row.failed_gates + 1;
      const branchPatch = { failed_gates: failedGates, failure_context: detail };
      const note = `gate failed (${failedGates} of ${config.retryLimit}): ${detail}`;
      if (failedGates >= config.retryLimit) return needsHuman(row, pending, note, branchPatch);
      store.transition(pickForCorrection(pending, detail), "retry", { note, branchPatch });
      log(`gatekeeper: ${label} failed the gate, sent back to the Fixer`);
    } else {
      log(`gatekeeper: ${label} waiting, ${gate.reason}`);
      if (gate.analysed === false) return "unanalysed";
    }
  };

  const pollAll = async () => {
    const errors = [];
    const unanalysed = [];
    for (const row of store.fixBranches()) {
      const members = store.members(row.branch);
      const pending = members.filter(({ status }) => status === "pending_gate");
      // The Fixer isn't done with this branch while one of its findings is in its hands.
      if (pending.length === 0 || members.some(({ status }) => ["in_progress", "retry"].includes(status))) continue;
      try {
        if ((await poll(row, members, pending)) === "unanalysed") unanalysed.push(row.branch);
      } catch (error) {
        // The findings stay pending_gate, and the next poll tries again.
        errors.push(`${row.branch}: ${error.message}`);
        log(`gatekeeper: ${row.branch} poll failed: ${error.message}`);
      }
    }
    return { errors, unanalysed };
  };

  /**
   * SonarQube Cloud's Free plan never analyses a pull request that merges into another one's branch. Once the wait
   * is over, those go to a person, so that they don't hold up every night.
   */
  const giveUpOn = (branches) => {
    for (const row of branches.map((branch) => store.fixBranch(branch))) {
      if (row.source_pr === null) continue;
      const pending = store.members(row.branch).filter(({ status }) => status === "pending_gate");
      needsHuman(row, pending, `SonarQube Cloud didn't analyse PR #${row.pr_number}. Its Free plan only covers pull requests into the main branch. Review and merge it yourself`);
    }
  };

  const lastProgress = () =>
    Math.max(startedAt, Date.parse(store.getScanState("last_run")?.at ?? 0), Date.parse(store.lastTransitionAt() ?? 0));

  const toFixer = (errors, findings, reason) => ({ errors, handoff: { agent: "fixer", reason, payload: { findings } } });
  const summarise = (text) => [text, describeFixes(checkedPlaces(store, store.getScanState("last_run")?.at ?? ""))].filter(Boolean).join(" ");

  return crewAgent({
    id: "gatekeeper",
    name: "Gatekeeper",
    instructions: "Open one pull request per branch of fixes and merge it when it passes the quality gate. Hand failed ones back to the Fixer, or leave them for a human.",
    handoffs: ["fixer"],
    steps: [
      {
        id: "poll_pending_gates",
        description: "Check the quality gate of every branch of fixes, then merge, retry or escalate.",
        run: async () => {
          for (;;) {
            const { errors, unanalysed } = await pollAll();
            const toRetry = store.list("new", "retry").length;
            // While a fix is interrupted the Fixer can't continue either, so wait a moment first.
            if (toRetry > 0 && store.list("in_progress").length === 0) return toFixer(errors, toRetry, `${count(toRetry, "finding")} to fix again`);
            if (store.list("in_progress", "pending_gate").length === 0) return { errors, summary: summarise("Every fix it was waiting for is settled.") };
            if (Date.now() - lastProgress() >= config.waitMs) {
              // Without a wait, as in `npm run gatekeeper`, one poll says nothing about whether an analysis will come.
              if (config.waitMs > 0) giveUpOn(unanalysed);
              const open = store.list("in_progress", "pending_gate").length;
              if (open === 0) return { errors, summary: summarise("Every fix it was waiting for is settled.") };
              log(`gatekeeper: stopping with ${open} finding(s) still open; the next night resumes them`);
              return { errors, summary: summarise(`Stopped waiting with ${count(open, "finding")} still open. The next night resumes.`) };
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
