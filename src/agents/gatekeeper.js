import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { fixCosts } from "../cost.js";
import { checkedPlaces, describeFixPull, describeFixes } from "../fix-prs.js";
import { count } from "../markdown.js";
import { crewAgent } from "../omega.js";
import { pathOf } from "../problems.js";
import { NO_LESSONS, closedLesson, gateLesson } from "../lessons.js";
import { GATE_PASSED_NOTE, riskReasons } from "../risk.js";
import { UNTIMED } from "../shift.js";

// How long a timed night waits before it tries an interrupted fix again. Git or the network may be down for hours.
const INTERRUPTED_RETRY_MS = 5 * 60_000;

const isAwaiting = ({ status }) => status === "awaiting_approval";

/**
 * Opens one pull request per fix branch and polls it until every gate settles, a finding needs the Fixer again, or
 * nothing has moved for GATE_WAIT_MINUTES. Branches still waiting then are picked up by the next night. The gate
 * judges a branch as a whole, so its findings are merged or sent to a person together.
 *
 * In a timed night it never ends the night early. It keeps polling until the next scan is due or there is something to
 * fix, and hands over. Each poll's outcome is stored before it waits, so a crash while waiting repeats nothing.
 */
export function createGatekeeper({ config, store, sonar, github, log, logError = log, shift = UNTIMED, now = () => new Date(), sleep = delay, lessons = NO_LESSONS }) {
  const startedAt = now().getTime();

  const needsHuman = (row, held, reason, branchPatch) => {
    store.transitionAll(held, "needs_human", { note: reason, branchPatch });
    log(`gatekeeper: ${row.branch} needs a human: ${reason}`);
  };

  // Checked again here, so a finding claimed before the rule existed or was tightened isn't merged either.
  // GUARDRAILS=FALSE lifts this, but never the quality gate.
  const needsReview = (finding) => config.guardrails && (finding.risk === "high" || riskReasons(finding, config.risk).length > 0);

  /** Finds or opens the branch's PR, and keeps its description in step with the fixes it holds. */
  const describe = (row, members, gate) =>
    describeFixPull({
      source: row.source_pr === null ? undefined : store.source(row.source_pr),
      base: row.base ?? config.baseBranch,
      members,
      needsReview: members.some(needsReview),
      gate,
      costs: fixCosts(store, members.map(({ id }) => id))
    });

  /** Finds or opens the branch's PR, and rewrites its description when what it says has changed, such as a cost. */
  const ensurePullRequest = async (row, members) => {
    const base = row.base ?? config.baseBranch;
    const text = describe(row, members);
    const bodyHash = createHash("sha256").update(`${text.title}\n${text.body}`).digest("hex");
    if (row.pr_number !== null && row.described === members.length && row.body_hash === bodyHash) return row;
    const known = row.pr_number === null ? await github.findPullRequest(row.branch, base, row.head_sha) : { number: row.pr_number, html_url: row.pr_url };
    if (known !== undefined) await github.updatePullRequest(known.number, text);
    // A crash right after opening it is safe: the next poll finds it.
    const pull = known ?? (await github.createPullRequest({ branch: row.branch, base, ...text }));
    if (known === undefined) log(`gatekeeper: opened PR #${pull.number}, ${text.title}`);
    return store.savePullRequest(row.branch, { number: pull.number, url: pull.html_url, described: members.length, bodyHash });
  };

  /** Sends one finding back to correct the branch: one in a file the gate complains about, else the latest. */
  const pickForCorrection = (held, detail) =>
    held.find((finding) => {
      const file = finding.detail.file ?? (finding.detail.component && pathOf(finding.detail.component));
      return file && detail.includes(file);
    }) ?? held.at(-1);

  const settleMerged = (row, held, pull) => {
    const label = `PR #${pull.number}`;
    if (config.guardrails && held.every(isAwaiting)) {
      // Whoever reviewed it may have added commits of their own.
      store.transitionAll(held, "done", { note: `${label} was approved and merged by a reviewer` });
      return;
    }
    // Either we merged it and died before saving that, or a person merged it.
    if (pull.head.sha !== row.head_sha) {
      needsHuman(row, held, `${label} was merged at a commit the crew didn't push`);
      return;
    }
    const ours = store.getPoll(held[0]).last_result === "PASS";
    store.transitionAll(held, "done", { note: ours ? `${label} merged after the gate passed` : `${label} was merged outside the crew` });
  };

  /** The PR's head isn't the commit we pushed last. */
  const settleOtherHead = (row, members, held, pull) => {
    const label = `PR #${pull.number}`;
    // GitHub can take a moment to show a push. Anything but an earlier tip of ours is someone else's commit.
    if (members.some((finding) => [finding.base_sha, finding.head_sha].includes(pull.head.sha))) {
      log(`gatekeeper: ${label} waiting for GitHub to show the new commit`);
    } else if (held.every(isAwaiting)) {
      log(`gatekeeper: ${label} has new commits by someone else, so it has to be merged on GitHub`);
    } else {
      needsHuman(row, held, `${label} has commits the crew didn't push`);
    }
  };

  const settlePassed = async (row, members, held, pull) => {
    const label = `PR #${pull.number}`;
    if (pull.mergeable_state === "dirty") {
      needsHuman(row, held, `the gate passed, but ${label} has merge conflicts`);
      return;
    }
    // The description shows each fix's proof, which ends with the gate.
    if (members.some(({ proof }) => proof?.status === "proven")) await github.updatePullRequest(pull.number, describe(row, members, "PASS"));
    const risky = members.filter(needsReview);
    if (risky.length > 0) {
      for (const { id, risk } of risky) if (risk !== "high") store.update(id, { risk: "high" });
      const passed = held.filter((finding) => !isAwaiting(finding));
      if (passed.length === 0) return;
      store.transitionAll(passed, "awaiting_approval", { note: `${GATE_PASSED_NOTE}: ${label} waits for your approval` });
      log(`gatekeeper: ${label} passed and waits for approval, npm run approve -- ${passed[0].id}`);
      return;
    }
    await github.mergePullRequest(pull.number, row.head_sha);
    store.transitionAll(held, "done", { note: `gate passed, ${label} merged` });
    log(`gatekeeper: ${label} passed and was merged, with ${count(held.length, "fix", "fixes")}`);
  };

  /**
   * One lesson per rule, or per type for findings without one, that the branch's findings break. Stored before the
   * status changes, under a key of the event, so that a step repeated after a crash doesn't store it twice.
   */
  const learn = async (held, { key, event, text }) => {
    const kinds = new Map(held.map((finding) => [finding.detail.rule ?? finding.type, finding]));
    for (const [kind, finding] of kinds) await lessons.record(finding, { key: `${key}:${kind}`, event, text });
  };

  const settleClosed = async (row, held, pull) => {
    await learn(held, { key: `closed:${row.branch}:${pull.number}`, event: "PR closed", text: closedLesson(pull.number) });
    needsHuman(row, held, `PR #${pull.number} was closed without being merged`);
  };

  const settleFailed = async (row, held, pull) => {
    const detail = await sonar.gateFailureDetail(pull.number);
    const failedGates = row.failed_gates + 1;
    await learn(held, { key: `gate:${row.branch}:${failedGates}`, event: "gate failed", text: gateLesson(detail) });
    const branchPatch = { failed_gates: failedGates, failure_context: detail };
    const note = `gate failed (${failedGates} of ${config.retryLimit}): ${detail}`;
    if (failedGates >= config.retryLimit) {
      needsHuman(row, held, note, branchPatch);
      return;
    }
    store.transition(pickForCorrection(held, detail), "retry", { note, branchPatch });
    log(`gatekeeper: PR #${pull.number} failed the gate, sent back to the Fixer`);
  };

  /**
   * Checks one PR. `held` are its findings that wait for the gate or for approval. Returns "unanalysed" if SonarQube
   * Cloud has no analysis of the PR at all.
   */
  const poll = async (found, members, held) => {
    const savePolls = (result) => {
      for (const finding of held) store.savePoll({ ...finding, head_sha: found.head_sha }, result ?? store.getPoll(finding)?.last_result ?? "WAITING");
    };
    // Saved before any request, so a restart knows which branch and attempt it was polling.
    savePolls();
    const row = await ensurePullRequest(found, members);
    const pull = await github.getPullRequest(row.pr_number);
    if (pull.merged) {
      settleMerged(row, held, pull);
    } else if (pull.state === "closed") {
      await settleClosed(row, held, pull);
    } else if (pull.head.sha === row.head_sha) {
      const gate = await sonar.pullRequestGate(pull.number, row.head_sha);
      savePolls(gate.result);
      if (gate.result === "PASS") await settlePassed(row, members, held, pull);
      else if (gate.result === "FAIL") await settleFailed(row, held, pull);
      else log(`gatekeeper: PR #${pull.number} waiting, ${gate.reason}`);
      return gate.analysed === false ? "unanalysed" : undefined;
    } else {
      settleOtherHead(row, members, held, pull);
    }
    return undefined;
  };

  /** Polls every branch that waits for its gate, and with `approvals` also those that wait for a person. */
  const pollAll = async (approvals) => {
    const errors = [];
    const unanalysed = [];
    for (const row of store.fixBranches()) {
      const members = store.members(row.branch);
      const held = members.filter(({ status }) => ["pending_gate", "awaiting_approval"].includes(status));
      const isPending = !held.every(isAwaiting);
      // The Fixer isn't done with this branch while one of its findings is in its hands.
      if (!(isPending || (approvals && held.length > 0)) || members.some(({ status }) => ["in_progress", "retry"].includes(status))) continue;
      try {
        if ((await poll(row, members, held)) === "unanalysed" && isPending) unanalysed.push(row.branch);
      } catch (error) {
        // The findings stay pending_gate, and the next poll tries again.
        errors.push(`${row.branch}: ${error.message}`);
        logError(`gatekeeper: ${row.branch} poll failed: ${error.message}`);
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

  /** Whether every fix on a branch has been polled for GATE_WAIT_MINUTES. */
  const waitedLongEnough = (branch) =>
    store
      .members(branch)
      .filter(({ status }) => status === "pending_gate")
      .every((finding) => now().getTime() - Date.parse(store.getPoll(finding).started_at) >= config.waitMs);

  const toFixer = (errors, findings, reason) => ({ errors, handoff: { agent: "fixer", reason, payload: { findings } } });
  const summarise = (text) => [text, describeFixes(checkedPlaces(store, store.getScanState("last_run")?.at ?? ""))].filter(Boolean).join(" ");

  /** What follows a poll when the night lasts until its work is done. Undefined means wait and poll again. */
  const nextUntimed = (errors, unanalysed) => {
    const toRetry = store.list("new", "retry").length;
    // While a fix is interrupted the Fixer can't continue either, so wait a moment first.
    if (toRetry > 0 && store.list("in_progress").length === 0) return toFixer(errors, toRetry, `${count(toRetry, "finding")} to fix again`);
    const settled = () => ({ errors, summary: summarise("Every fix it was waiting for is settled.") });
    if (store.list("in_progress", "pending_gate").length === 0) return settled();
    if (now().getTime() - lastProgress() < config.waitMs) return undefined;
    // Without a wait, as in `npm run gatekeeper`, one poll says nothing about whether an analysis will come.
    if (config.waitMs > 0) giveUpOn(unanalysed);
    const open = store.list("in_progress", "pending_gate").length;
    if (open === 0) return settled();
    log(`gatekeeper: stopping with ${open} finding(s) still open; the next night resumes them`);
    return { errors, summary: summarise(`Stopped waiting with ${count(open, "finding")} still open. The next night resumes.`) };
  };

  /** The same for a night that lasts NIGHT_HOURS. `since` is when this run of the Gatekeeper began. */
  const nextTimed = (errors, unanalysed, since) => {
    giveUpOn(unanalysed.filter(waitedLongEnough));
    if (shift.isOver()) {
      const open = store.list("new", "retry", "in_progress", "pending_gate").length;
      return { errors, summary: summarise(open === 0 ? "The night's time is up, and nothing is left open." : `The night's time is up with ${count(open, "finding")} still open. The next night resumes.`) };
    }
    if (shift.isScanDue()) return { errors, handoff: { agent: "scanner", reason: "the next scan is due", payload: {} } };
    const interrupted = store.list("in_progress").length;
    const toFix = store.list("new", "retry").length;
    if (interrupted === 0) return toFix > 0 ? toFixer(errors, toFix, `${count(toFix, "finding")} to fix`) : undefined;
    if (now().getTime() - since < INTERRUPTED_RETRY_MS) return undefined;
    return toFixer(errors, interrupted, `${count(interrupted, "interrupted fix", "interrupted fixes")} to resume`);
  };

  return crewAgent({
    id: "gatekeeper",
    name: "Gatekeeper",
    instructions: "Open one pull request per branch of fixes and merge it when it passes the quality gate. Hand failed ones back to the Fixer, or leave them for a human. In a timed night, call the Scanner again when its next scan is due.",
    handoffs: ["fixer", "scanner"],
    steps: [
      {
        id: "poll_pending_gates",
        description: "Check the quality gate of every branch of fixes, then merge, retry or escalate.",
        run: async () => {
          const since = now().getTime();
          for (let polls = 0; ; polls += 1) {
            // People take longer to approve than Sonar takes to analyse, so once per run is enough for those.
            const { errors, unanalysed } = await pollAll(polls === 0);
            const next = shift.timed ? nextTimed(errors, unanalysed, since) : nextUntimed(errors, unanalysed);
            if (next !== undefined) return next;
            await sleep(config.pollMs);
            const interrupted = store.list("in_progress").length;
            if (interrupted > 0 && !shift.timed) return toFixer(errors, interrupted, `${count(interrupted, "interrupted fix", "interrupted fixes")} to resume`);
          }
        }
      }
    ]
  });
}
