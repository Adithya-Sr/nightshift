import { setUpWorktree } from "../flaky.js";
import { buildPrompt } from "../prompts.js";
import { runAgent } from "../workflow.js";

/** The fix itself didn't work, as opposed to git or the network being unavailable. */
class FixFailed extends Error {}

const asFixFailure = (error) => {
  throw new FixFailed(error.message);
};

/**
 * Turns `new` and `retry` findings into pushed branches. In-flight work from an earlier run is
 * settled first.
 */
export async function runFixer({ config, store, git, tirion, log }) {
  const errors = [];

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
      await tirion(buildPrompt(finding), dir).catch(asFixFailure);
      // The message names no vulnerability, because the branch may be public before the fix is merged.
      const message = `Fix ${finding.id}\n\nNightshift-Attempt: ${finding.attempt}`;
      const sha = await git.commitFix(dir, finding.branch, baseSha, message).catch(asFixFailure);
      if (sha === undefined) throw new FixFailed("Tirion finished without changing any files");
      await handOver(finding, sha, "fix committed and pushed");
    } finally {
      if (dir !== undefined) await git.removeWorktree(dir);
    }
  };

  const handOver = async (finding, sha, note) => {
    await git.push(finding.branch, sha);
    store.transition(finding, "pending_gate", { patch: { head_sha: sha }, note: `${note} (${sha.slice(0, 12)})` });
    log(`fixer: ${finding.id} is waiting for the quality gate`);
  };

  const guarded = async (finding, work) => {
    try {
      await work();
    } catch (error) {
      if (error instanceof FixFailed) {
        store.transition(store.get(finding.id), "failed", { note: error.message });
        log(`fixer: ${finding.id} failed: ${error.message}`);
        return;
      }
      // Git or the network, not the fix. It stays in_progress, so the next pass picks it up where it stopped.
      errors.push(`${finding.id}: ${error.message}`);
      log(`fixer: ${finding.id} interrupted, will resume: ${error.message}`);
    }
  };

  await runAgent({
    id: "fixer",
    name: "Fixer",
    steps: [
      {
        id: "recover_in_progress",
        description: "Settle findings an earlier run left in progress.",
        run: async () => {
          const inFlight = store.list("in_progress");
          if (config.repoPath) await git.removeLeftoverWorktrees();
          for (const finding of inFlight) {
            await guarded(finding, async () => {
              const sha = finding.base_sha === null ? undefined : await git.finishedCommit(finding.branch, finding.base_sha);
              if (sha === undefined) {
                log(`fixer: ${finding.id} has no finished commit, repeating attempt ${finding.attempt}`);
                await attempt(finding);
              } else {
                await handOver(finding, sha, "recovered a finished commit without running Tirion again");
              }
            });
          }
        }
      },
      {
        id: "fix_ready_findings",
        description: "Fix new and retry findings, one Tirion run each.",
        run: async () => {
          for (const ready of store.list("new", "retry")) {
            // The checkpoint: stored before any git or Tirion work starts.
            const claimed = store.transition(ready, "in_progress", {
              patch: { attempt: ready.attempt + 1, branch: ready.id, base_sha: null, head_sha: null }
            });
            await guarded(claimed, () => attempt(claimed));
          }
        }
      }
    ]
  });
  return { errors };
}
