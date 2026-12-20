import { setUpWorktree } from "../flaky.js";
import { count } from "../markdown.js";
import { crewAgent } from "../omega.js";
import { buildPrompt } from "../prompts.js";
import { TRIAGE_NOTE, riskReasons } from "../risk.js";
import { noChangesReason } from "../tirion.js";

/** The fix itself didn't work, as opposed to git or the network being unavailable. */
class FixFailed extends Error {}

const asFixFailure = (error) => {
  throw new FixFailed(error.message);
};

/**
 * Turns `new` and `retry` findings into pushed branches. In-flight work from an earlier run is
 * settled first.
 */
export function createFixer({ config, store, git, tirion, log }) {
  /**
   * The triage decision, made before a finding is claimed. Returns whether the Fixer may work on it;
   * a high-risk finding goes to a human instead. One that is already marked high risk was requeued by a
   * person, so it may be fixed, but the Gatekeeper still won't merge it. With GUARDRAILS=FALSE nothing is held.
   */
  const triage = (finding) => {
    if (!config.guardrails) return true;
    const reasons = riskReasons(finding, config.risk);
    if (reasons.length === 0 || finding.risk === "high") return true;
    const note = `${TRIAGE_NOTE}, ${reasons.join("; ")}`;
    store.transition(finding, "needs_human", { patch: { risk: "high" }, note });
    log(`fixer: ${finding.id} needs a human, ${note}`);
    return false;
  };

  const claimNote = (risk) => {
    if (risk === "low") return "triage: low risk";
    return config.guardrails ? `${TRIAGE_NOTE}, requeued by a person, won't be merged automatically` : `${TRIAGE_NOTE}, but guardrails are off`;
  };

  // Runs one attempt of a finding that is already stored as in_progress.
  const attempt = async (claimed) => {
    let dir;
    try {
      const baseSha = await git.startAttempt(claimed.branch);
      // Saved before Tirion runs: after a crash, commits past this point are this attempt's.
      const finding = store.update(claimed.id, { base_sha: baseSha });
      dir = await git.addWorktree(finding.id, baseSha);
      await setUpWorktree(git, dir, config.tests).catch(asFixFailure);
      log(`fixer: ${finding.id} attempt ${finding.attempt}, running Tirion`);
      const outcome = await tirion(buildPrompt(finding), dir).catch(asFixFailure);
      // The message names no vulnerability, because the branch may be public before the fix is merged.
      const message = `Fix ${finding.id}\n\nNightshift-Attempt: ${finding.attempt}`;
      const sha = await git.commitFix(dir, finding.branch, baseSha, message).catch(asFixFailure);
      if (sha === undefined) throw new FixFailed(noChangesReason(outcome));
      await submitForGate(finding, sha, "fix committed and pushed");
    } finally {
      if (dir !== undefined) await git.removeWorktree(dir);
    }
  };

  const submitForGate = async (finding, sha, note) => {
    await git.push(finding.branch, sha);
    store.transition(finding, "pending_gate", { patch: { head_sha: sha }, note: `${note} (${sha.slice(0, 12)})` });
    log(`fixer: ${finding.id} is waiting for the quality gate`);
  };

  /** Returns the errors that left the finding unfinished: none, or one. */
  const guarded = async (finding, work) => {
    try {
      await work();
      return [];
    } catch (error) {
      if (error instanceof FixFailed) {
        store.transition(store.get(finding.id), "failed", { note: error.message });
        log(`fixer: ${finding.id} failed: ${error.message}`);
        return [];
      }
      // Git or the network, not the fix. It stays in_progress, so the next pass picks it up where it stopped.
      log(`fixer: ${finding.id} interrupted, will resume: ${error.message}`);
      return [`${finding.id}: ${error.message}`];
    }
  };

  return crewAgent({
    id: "fixer",
    name: "Fixer",
    instructions: "Have Tirion fix each finding on its own branch, then hand the branches over for gating.",
    handoffs: ["gatekeeper"],
    steps: [
      {
        // One step on purpose. Omega doesn't repeat finished steps after a crash, so a separate recovery
        // step would be skipped when the crash came later in the same run.
        id: "fix_findings",
        description: "Settle findings left in progress, send high-risk ones to a human, then fix the other new and retry ones, one Tirion run each. Name the agent to hand over to.",
        run: async () => {
          const errors = [];
          const inFlight = store.list("in_progress");
          if (config.repoPath) await git.removeLeftoverWorktrees();
          for (const finding of inFlight) {
            const failed = await guarded(finding, async () => {
              const sha = finding.base_sha === null ? undefined : await git.finishedCommit(finding.branch, finding.base_sha);
              if (sha === undefined) {
                log(`fixer: ${finding.id} has no finished commit, repeating attempt ${finding.attempt}`);
                await attempt(finding);
              } else {
                await submitForGate(finding, sha, "recovered a finished commit without running Tirion again");
              }
            });
            errors.push(...failed);
          }
          // Everything is triaged before the first fix, so a long Tirion run doesn't delay telling a human.
          const safe = store.list("new", "retry").filter(triage);
          for (const ready of safe) {
            const risk = ready.risk === "high" || riskReasons(ready, config.risk).length > 0 ? "high" : "low";
            // The checkpoint: stored before any git or Tirion work starts.
            const claimed = store.transition(ready, "in_progress", {
              patch: { risk, attempt: ready.attempt + 1, branch: ready.id, base_sha: null, head_sha: null },
              note: claimNote(risk)
            });
            errors.push(...(await guarded(claimed, () => attempt(claimed))));
          }
          // Interrupted fixes go along too: the Gatekeeper waits a moment, then hands them back.
          const open = store.list("pending_gate", "in_progress").length;
          if (open === 0) return { errors, summary: "No fix is ready for the quality gate." };
          return { errors, handoff: { agent: "gatekeeper", reason: `${count(open, "finding")} waiting for the quality gate`, payload: { findings: open } } };
        }
      }
    ]
  });
}
