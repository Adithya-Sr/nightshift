import { SETUP_FAILED, noChangesReason, shorten } from "../failure.js";
import { isShared, newBranchName } from "../fix-prs.js";
import { knownFlakyTests, setUpWorktree } from "../flaky.js";
import { count } from "../markdown.js";
import { crewAgent } from "../omega.js";
import { buildPrompt } from "../prompts.js";
import { NO_LESSONS, fixFailedLesson } from "../lessons.js";
import { NOT_REPRODUCED, findProofFiles, notPassingOnFix, notReproducedOnBase, proofPlan, runOnBase } from "../proof.js";
import { TRIAGE_NOTE, riskReasons } from "../risk.js";
import { UNTIMED } from "../shift.js";
import { verifyFix } from "../verify.js";

/**
 * The fix itself didn't work, as opposed to git or the network being unavailable. The message is the short reason for
 * the reports, and `output` is what was printed.
 */
class FixFailed extends Error {
  constructor(reason, output) {
    super(reason);
    this.name = "FixFailed";
    this.output = output;
  }
}

/** No test could show the problem, so the fix isn't pushed and a person decides whether the finding is real. */
class NotReproduced extends FixFailed {
  constructor(reason, output) {
    super(reason, output);
    this.name = "NotReproduced";
  }
}

const asFixFailure = (error) => {
  throw error instanceof FixFailed ? error : new FixFailed(shorten(error.message), error.output ?? error.message);
};

/** Flaky tests first, because they make other fixes look broken. Then corrections of a failed gate, then the rest. */
function inFixingOrder(findings) {
  const rank = ({ type, branch }) => {
    if (type === "flaky_test") return 0;
    return branch === null ? 2 : 1;
  };
  return findings.toSorted((a, b) => rank(a) - rank(b));
}

/** Whether the finding's fix is already in a pull request, so that this attempt corrects what the gate reported. */
const isCorrection = (finding) => finding.pr_number !== null;

/**
 * Turns `new` and `retry` findings into commits on pushed branches. All fixes for one pull request share a branch,
 * and so do all fixes for the base branch. In-flight work from an earlier run is settled first.
 */
export function createFixer({ config, store, git, github, tirion, log, logError = log, shift = UNTIMED, onAttemptRepeated = () => {}, lessons = NO_LESSONS }) {
  // The lessons an attempt was given are saved before Tirion runs, so that the status change that ends the attempt can
  // name them even when a crash came in between.
  const givenKey = ({ id, attempt }) => `lessons_given:${id}:${attempt}`;
  const given = {
    save: (finding, lessons) => store.setScanState(givenKey(finding), lessons),
    take: (finding) => store.getScanState(givenKey(finding)),
    forget: (finding) => store.deleteScanState(givenKey(finding))
  };
  // The same for an attempt's proof, which is checked before the branch moves and stored with pending_gate.
  const proofKey = ({ id, attempt }) => `proof:${id}:${attempt}`;

  /** Whether this attempt needs a proof. A correction of a failed gate keeps the proof of the fix it corrects. */
  const planFor = (finding) => (isCorrection(finding) ? undefined : proofPlan(finding, config.proofTests));

  /** Throws NotReproduced unless the fix's new proof test fails on `baseSha`. */
  const reproduce = async (finding, dir, baseSha, outcome) => {
    const files = await findProofFiles(git, dir, baseSha);
    if (files.length === 0) throw new NotReproduced("Tirion added no test named nightshift:", outcome?.output);
    log(`fixer: ${finding.id} running its proof test on the base commit`);
    const before = await runOnBase({ git, tests: config.tests, baseSha, files }).catch((error) => {
      throw new FixFailed("couldn't check the proof: setup failed on the base commit", error.message);
    });
    const reason = notReproducedOnBase(before);
    if (reason !== undefined) throw new NotReproduced(reason, before.output);
  };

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

  /** The branch for new fixes of one pull request, or of the base branch: one still waiting for its gate, else a new one. */
  const branchFor = async (sourcePr) => {
    for (const { branch, source_pr: pr, pr_number: number } of store.fixBranches()) {
      if (pr !== sourcePr || !isShared(branch)) continue;
      const members = store.members(branch);
      // Nothing may be added to a pull request that a person is looking at.
      const withPerson = members.some(({ status }) => ["needs_human", "awaiting_approval"].includes(status));
      if (withPerson || !members.some(({ status }) => status === "pending_gate")) continue;
      // A person may have merged or closed it meanwhile. If GitHub can't say, the Gatekeeper finds out later.
      const pull = number === null ? undefined : await github.getPullRequest(number).catch(() => undefined);
      if (pull === undefined || pull.state === "open") return branch;
    }
    const branch = newBranchName(sourcePr);
    store.addFixBranch({ branch, sourcePr, base: sourcePr === null ? null : store.source(sourcePr).head_ref });
    return branch;
  };

  /** Throws unless the tests show that a fix broke nothing. `outcome` is what Tirion returned. */
  const checkTests = async (finding, dir, baseSha, outcome, base) => {
    const plan = planFor(finding);
    if (plan?.run) await reproduce(finding, dir, baseSha, outcome);
    const flaky = knownFlakyTests(store);
    const own = flaky.find(({ id }) => id === finding.id);
    log(`fixer: ${finding.id} running the tests on the fix`);
    const { status, reason, output, results = [] } = await verifyFix({ git, tests: config.tests, dir, baseSha, flaky, own });
    if (status === "failed") throw new FixFailed(reason, [outcome?.output, output].filter(Boolean).join("\n\n"));
    if (plan?.run) {
      const failure = status === "passed" ? notPassingOnFix(results) : `the tests can't run on the fix: ${reason}`;
      if (failure !== undefined) throw new FixFailed(`proof failed: ${failure}`, output);
      store.setScanState(proofKey(finding), { status: "proven", text: `reproduced on ${base}: failed as expected; on the fix: passed` });
      return;
    }
    if (plan?.skip) store.setScanState(proofKey(finding), { status: "skipped", reason: plan.skip });
    if (status === "passed") return;
    // Tirion couldn't get its own test run to pass either, so nothing speaks for this fix.
    if (outcome?.gaveUp) throw new FixFailed(outcome.gaveUp, outcome.output);
    log(`fixer: ${finding.id} can't be checked with tests, because ${reason}`);
  };

  // Runs one attempt of a finding that is already stored as in_progress.
  const attempt = async (claimed) => {
    let dir;
    try {
      const { base, failure_context: failure } = store.fixBranch(claimed.branch);
      if (claimed.source_pr !== null && !store.source(claimed.source_pr).open) throw new FixFailed(`PR #${claimed.source_pr} was closed`);
      const baseSha = await git.startAttempt(claimed.branch, base ?? config.baseBranch);
      if (baseSha === undefined) throw new FixFailed(`the branch ${base} no longer exists`);
      // Saved before Tirion runs: after a crash, commits past this point are this attempt's.
      const finding = store.update(claimed.id, { base_sha: baseSha });
      dir = await git.addWorktree(finding.id, baseSha);
      await setUpWorktree(git, dir, config.tests).catch((error) => {
        throw new FixFailed(SETUP_FAILED, error.message);
      });
      log(`fixer: ${finding.id} attempt ${finding.attempt}, running Tirion`);
      const recalled = await lessons.recall(finding);
      given.save(finding, recalled);
      if (recalled.length > 0) log(`fixer: ${finding.id} gets ${recalled.length} lesson(s) from earlier attempts`);
      const prompt = buildPrompt(finding, isCorrection(finding) ? failure : null, knownFlakyTests(store), recalled, { proof: Boolean(planFor(finding)?.run) });
      const outcome = await tirion(prompt, dir, `${finding.id} attempt ${finding.attempt}`, { kind: "fix", findingId: finding.id, attempt: finding.attempt }).catch(asFixFailure);
      // The message names no vulnerability, because the branch may be public before the fix is merged.
      const message = `Fix ${finding.id}\n\nNightshift-Attempt: ${finding.attempt}`;
      const verify = () => checkTests(finding, dir, baseSha, outcome, base ?? config.baseBranch);
      const sha = await git.commitFix(dir, finding.branch, baseSha, message, verify).catch(asFixFailure);
      if (sha === undefined) {
        // Asked to change nothing when it can't reproduce the problem.
        if (planFor(finding)?.run && !outcome?.editsBlocked) throw new NotReproduced("Tirion couldn't write a test that fails before the fix", outcome?.output ?? outcome?.answer);
        throw new FixFailed(noChangesReason(outcome), outcome?.output ?? outcome?.answer);
      }
      await submitForGate(finding, sha, "fix committed and pushed");
    } finally {
      if (dir !== undefined) await git.removeWorktree(dir);
    }
  };

  const submitForGate = async (finding, sha, note) => {
    await git.push(finding.branch, sha);
    const proof = store.getScanState(proofKey(finding));
    store.transition(finding, "pending_gate", {
      patch: { head_sha: sha, ...(proof === undefined ? {} : { proof }) },
      // A new fix can join a branch that still has a failed gate to correct. That correction needs the gate's report.
      branchPatch: { head_sha: sha, ...(isCorrection(finding) ? { failure_context: null } : {}) },
      note: `${note} (${sha.slice(0, 12)})`,
      lessons: given.take(finding)
    });
    given.forget(finding);
    store.deleteScanState(proofKey(finding));
    log(`fixer: ${finding.id} is waiting for the quality gate`);
  };

  const recordFailure = async (id, error) => {
    const { message: reason, output } = error;
    const finding = store.get(id);
    // Stored first: a repeat after a crash finds it by its key, but a lesson lost in between would stay lost.
    await lessons.record(finding, { key: `${id}:${finding.attempt}:failed`, event: "fix failed", text: fixFailedLesson(reason) });
    const used = given.take(finding);
    const cleared = { branch: null, base_sha: null, head_sha: null };
    if (error instanceof NotReproduced) {
      // Nothing is pushed. A person decides whether the problem is real.
      const proof = { status: "not_reproduced", reason };
      store.transition(finding, "needs_human", { patch: { ...cleared, proof }, note: NOT_REPRODUCED, output, lessons: used });
    } else if (isCorrection(finding)) {
      // Its fix is still in the pull request. The Gatekeeper counts the failed gate again, up to RETRY_LIMIT.
      store.transition(finding, "pending_gate", { note: `couldn't correct the failed gate: ${reason}`, output, lessons: used });
    } else {
      // Nothing of it is on the branch, so a later attempt may use another one.
      store.transition(finding, "failed", { patch: cleared, note: reason, output, lessons: used });
    }
    given.forget(finding);
    store.deleteScanState(proofKey(finding));
    log(`fixer: ${id} failed: ${reason}`);
  };

  /** Returns the errors that left the finding unfinished: none, or one. */
  const guarded = async (finding, work) => {
    try {
      await work();
      return [];
    } catch (error) {
      if (error instanceof FixFailed) {
        await recordFailure(finding.id, error);
        return [];
      }
      // Git or the network, not the fix. It stays in_progress, so the next pass picks it up where it stopped.
      logError(`fixer: ${finding.id} interrupted, will resume: ${error.message}`);
      return [`${finding.id}: ${error.message}`];
    }
  };

  return crewAgent({
    id: "fixer",
    name: "Fixer",
    instructions: "Have Tirion fix each finding in its own commit, on one branch per checked pull request, then hand the branches over for gating.",
    handoffs: ["gatekeeper"],
    steps: [
      {
        // One step on purpose. Omega doesn't repeat finished steps after a crash, so a separate recovery
        // step would be skipped when the crash came later in the same run.
        id: "fix_findings",
        description: "Settle findings left in progress, send high-risk ones to a human, then fix the other new and retry ones, one Tirion run each. Name the agent to hand over to.",
        run: async () => {
          const errors = [];
          // An interrupted fix can have a commit that isn't pushed yet. Starting another one on its branch would lose it.
          const interrupted = new Set();
          const settle = async (finding, work) => {
            const failed = await guarded(finding, work);
            if (failed.length > 0) interrupted.add(finding.source_pr);
            errors.push(...failed);
          };

          const inFlight = store.list("in_progress");
          if (config.repoPath) await git.removeLeftoverWorktrees();
          for (const finding of inFlight) {
            await settle(finding, async () => {
              const sha = finding.base_sha === null ? undefined : await git.finishedCommit(finding.branch, finding.base_sha);
              if (sha === undefined) {
                log(`fixer: ${finding.id} has no finished commit, repeating attempt ${finding.attempt}`);
                onAttemptRepeated(finding.id);
                await attempt(finding);
              } else {
                await submitForGate(finding, sha, "recovered a finished commit without running Tirion again");
              }
            });
          }

          // Everything is triaged before the first fix, so a long Tirion run doesn't delay telling a human.
          const safe = store.list("new", "retry").filter(triage);
          const branches = new Map();
          let started = 0;
          for (const ready of inFixingOrder(safe)) {
            // In a timed night a long list doesn't hold up the gates and the next scan. The rest is fixed after them.
            if (shift.isOver() || (started > 0 && shift.isScanDue())) {
              log(`fixer: ${shift.isOver() ? "the night's time is up" : "the next scan is due"}, leaving the other findings for later`);
              break;
            }
            const { source_pr: sourcePr } = ready;
            if (interrupted.has(sourcePr)) continue; // The next pass continues, once the interrupted fix is settled.
            if (ready.branch === null && !branches.has(sourcePr)) branches.set(sourcePr, await branchFor(sourcePr));
            const risk = ready.risk === "high" || riskReasons(ready, config.risk).length > 0 ? "high" : "low";
            const place = ready.branch === null ? { branch: branches.get(sourcePr), pr_number: null } : {};
            // The checkpoint: stored before any git or Tirion work starts.
            const claimed = store.transition(ready, "in_progress", {
              // A new fix needs a new proof. A correction keeps the one of the fix it corrects.
              patch: { risk, attempt: ready.attempt + 1, base_sha: null, head_sha: null, ...place, ...(ready.pr_number === null ? { proof: null } : {}) },
              note: claimNote(risk)
            });
            started += 1;
            await settle(claimed, () => attempt(claimed));
          }
          // Interrupted fixes go along too: the Gatekeeper waits a moment, then hands them back.
          const open = store.list("pending_gate", "in_progress").length;
          if (open === 0 && !shift.timed) return { errors, summary: "No fix is ready for the quality gate." };
          return { errors, handoff: { agent: "gatekeeper", reason: `${count(open, "finding")} waiting for the quality gate`, payload: { findings: open } } };
        }
      }
    ]
  });
}
