import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fixesFor, isCrewPull } from "./fix-prs.js";
import { knownFlakyTests } from "./flaky.js";
import { replaceFile } from "./log.js";
import { statusText } from "./main-report.js";
import { count, renderReport } from "./markdown.js";
import { addCode, hotspotProblem, issueProblem, reviewProblem } from "./problems.js";
import { withProof } from "./proof.js";
import { REVIEW_SCHEMA, buildReviewPrompt } from "./prompts.js";
import { isSameCommit } from "./sonar.js";

const DAY_MS = 86_400_000;
const MAX_LOOKBACK_DAYS = 7;
// Findings the Fixer isn't working on, and whose fix isn't waiting in a pull request.
const IDLE = ["new", "retry", "failed", "needs_human"];

/**
 * Checks every open pull request that the crew didn't open itself, and those closed since the last time. Writes
 * reports/pr-<number>.md for each, and stores the bugs of open ones as findings, so the Fixer can fix them.
 * Tirion reviews a commit once: its answer is saved before anything else, so neither a crash nor an unchanged PR
 * costs a second run. Sonar is asked every time, because an issue can be resolved without a commit.
 */
export async function reportPullRequests({ config, store, sonar, github, git, tirionReview, log, now = () => new Date() }) {
  const startedAt = now();
  const saved = store.getScanState("pr_reports_since");
  // The limit stops a closed PR that can never be checked from being retried forever.
  const since = saved === undefined ? undefined : new Date(Math.max(Date.parse(saved), startedAt.getTime() - MAX_LOOKBACK_DAYS * DAY_MS));
  const { repository } = config.github;
  const listed = await github.pullRequestsToReport(since);
  const pulls = listed.filter((pull) => !isCrewPull(pull, repository, store));
  const fixedTypes = config.sonar.issueTypes.split(",").map((type) => type.trim());
  const rules = new Map();
  const errors = [];

  const check = async (name, pull, work) => {
    try {
      return { name, ...(await work()) };
    } catch (error) {
      errors.push(`PR #${pull.number}, ${name}: ${error.message}`);
      log(`scanner: PR #${pull.number}, ${name} failed: ${error.message}`);
      return { name, complete: false, note: `failed: ${error.message}`, found: [] };
    }
  };

  const ruleFor = async ({ rule, organization }) => {
    if (!rules.has(rule)) rules.set(rule, await sonar.rule(rule, organization));
    return rules.get(rule);
  };

  // Both checks return what they `found` as { problem, type, identity, detail }. Without a type it's only reported.
  const askSonar = async (pull) => {
    if (!config.sonar.token || !config.sonar.projectKey) return { complete: false, note: "SONAR_TOKEN or SONAR_PROJECT_KEY isn't set.", found: [] };
    const analysis = await sonar.pullRequestProblems(pull.number);
    if (analysis === undefined) return { complete: false, note: "hasn't analysed this pull request yet.", found: [] };

    const found = [];
    for (const issue of analysis.issues) {
      found.push({
        problem: issueProblem(issue, await ruleFor(issue), sonar.pageFor("issues", issue.key, pull.number)),
        type: fixedTypes.includes(issue.type) ? "cve" : undefined,
        identity: { project: config.sonar.projectKey, pr: pull.number, issue: issue.key },
        detail: {
          issue: issue.key,
          rule: issue.rule,
          issueType: issue.type,
          severity: issue.severity,
          impacts: issue.impacts ?? [],
          message: issue.message,
          component: issue.component,
          line: issue.line ?? null,
          tags: issue.tags ?? []
        }
      });
    }
    for (const hotspot of analysis.hotspots) {
      found.push({
        problem: hotspotProblem(hotspot, sonar.pageFor("hotspots", hotspot.key, pull.number)),
        type: "hotspot",
        identity: { project: config.sonar.projectKey, pr: pull.number, hotspot: hotspot.key },
        detail: {
          hotspot: hotspot.key,
          rule: hotspot.ruleKey,
          category: hotspot.securityCategory,
          probability: hotspot.vulnerabilityProbability,
          message: hotspot.message,
          component: hotspot.component,
          line: hotspot.line ?? null
        }
      });
    }
    const complete = isSameCommit(analysis.sha, pull.head.sha);
    return { complete, note: complete ? "analysed this commit." : `has only analysed an older commit (${analysis.sha || "unknown"}), so line numbers can be off.`, found };
  };

  const askTirion = async (pull, reported) => {
    const { sha } = pull.head;
    let review = store.getReview(pull.number, sha);
    if (review === undefined) {
      const known = store
        .list()
        .filter(({ type, source_pr: pr, status }) => type === "code_bug" && pr === pull.number && !["done", "dropped"].includes(status))
        .map(({ id, detail }) => ({ knownId: id, file: detail.file, line: detail.line, title: detail.title }));
      const others = reported.map(({ problem }) => ({ file: problem.file, line: problem.line, title: problem.title }));
      let dir;
      try {
        dir = await git.addWorktree(`pr-${pull.number}`, sha);
        const diffFile = await git.writeDiff(dir, pull.base.sha, sha);
        log(`scanner: PR #${pull.number}, Tirion is reviewing ${sha.slice(0, 12)}`);
        review = await tirionReview(buildReviewPrompt(pull, diffFile, { known, others, flaky: knownFlakyTests(store) }), REVIEW_SCHEMA, dir, `review of PR #${pull.number}`, { kind: "pr_review", prNumber: pull.number });
        store.saveReview(pull.number, sha, review);
      } finally {
        if (dir !== undefined) await git.removeWorktree(dir);
      }
    }
    const found = review.bugs.map(({ knownId, ...bug }) => ({
      problem: reviewProblem(bug),
      type: "code_bug",
      // Tirion can word a bug differently each time, so it says which known one it means.
      knownId: knownId && store.get(knownId)?.source_pr === pull.number ? knownId : undefined,
      identity: { pr: pull.number, file: bug.file, title: bug.title },
      detail: bug
    }));
    return { complete: true, note: "reviewed this commit. Its findings come from an AI, so confirm them before acting.", found, summary: review.summary };
  };

  /** Stores one type of bug that a finished check found in a PR, and drops the ones that are gone from it. */
  const track = (number, type, found) => {
    const docs = [];
    for (const { problem, identity, detail, knownId } of found.filter((entry) => entry.type === type)) {
      const { id, created } = knownId === undefined ? store.addFinding({ type, identity, detail, sourcePr: number }) : { id: knownId, created: false };
      if (created) log(`scanner: new finding ${id} in PR #${number}`);
      docs.push({ id, doc: { ...problem } });
      problem.id = id;
      const finding = store.get(id);
      if (finding.status === "dropped") {
        store.transition(finding, "new", { patch: { branch: null, base_sha: null, head_sha: null, pr_number: null }, note: `found again in PR #${number}` });
      }
    }
    store.saveDocs(type, docs, number);
    const present = new Set(docs.map(({ id }) => id));
    for (const finding of store.list(...IDLE)) {
      if (finding.source_pr !== number || finding.type !== type || present.has(finding.id)) continue;
      store.transition(finding, "dropped", { note: `no longer in PR #${number}` });
    }
  };

  for (const pull of pulls) {
    try {
      await git.fetchPullRequest(pull.number);
      const fromSonar = await check("SonarQube Cloud", pull, () => askSonar(pull));
      const fromTirion = await check("Tirion", pull, () => askTirion(pull, fromSonar.found));
      const problems = [...fromSonar.found, ...fromTirion.found].map(({ problem }) => problem);
      await addCode(git, pull.head.sha, problems);

      const isFork = pull.head.repo?.full_name !== repository;
      if (pull.state === "open" && !isFork) {
        if (fromSonar.complete) for (const type of ["cve", "hotspot"]) track(pull.number, type, fromSonar.found);
        if (fromTirion.complete) track(pull.number, "code_bug", fromTirion.found);
      }
      const { number, title, state, merged_at, html_url, user, head, base } = pull;
      store.saveSource({
        number,
        title,
        author: user?.login ?? "unknown",
        url: html_url,
        headRef: head.ref,
        open: state === "open",
        checkedAt: startedAt.toISOString(),
        report: {
          pull: { number, title, state, merged_at, html_url, user: { login: user?.login ?? "unknown" }, head: { ref: head.ref, sha: head.sha }, base: { ref: base.ref } },
          isFork,
          summary: fromTirion.summary,
          checks: [fromSonar, fromTirion].map(({ name, complete, note }) => ({ name, complete, note })),
          problems,
          at: startedAt.toISOString()
        }
      });
      writePullRequestReport({ config, store }, number);
      log(`scanner: PR #${number}, ${problems.length} problem(s), see reports/pr-${number}.md`);
    } catch (error) {
      errors.push(`PR #${pull.number}: ${error.message}`);
      log(`scanner: PR #${pull.number} failed: ${error.message}`);
    }
  }

  const open = new Set(listed.filter(({ state }) => state === "open").map(({ number }) => number));
  for (const finding of store.list(...IDLE, "pending_gate")) {
    if (finding.source_pr === null || open.has(finding.source_pr)) continue;
    const left = finding.status === "pending_gate" && finding.pr_number !== null ? `. Its fix is still in PR #${finding.pr_number}` : "";
    store.transition(finding, "dropped", { note: `PR #${finding.source_pr} was merged or closed${left}` });
  }
  for (const source of store.sources()) if (source.open && !open.has(source.number)) store.closeSource(source.number);

  // After an error, the next run looks back as far as this one did, so a PR closed meanwhile still gets its report.
  if (errors.length === 0 || saved === undefined) store.setScanState("pr_reports_since", startedAt.toISOString());
  return { errors };
}

/** Writes one PR's report from the store, with how far its fixes got by now. */
function writePullRequestReport({ config, store }, number) {
  const { isFork, problems, ...report } = store.source(number).report;
  const withStatus = problems.map((problem) => {
    const finding = problem.id && store.get(problem.id);
    if (!finding) return problem;
    const status = statusText(finding, store.transitions(finding.id).at(-1).note ?? "no reason recorded");
    return { ...withProof(problem, finding, store.getPoll(finding)?.last_result), status };
  });
  const fixes = fixesFor(store, number)
    .filter(({ pr_number: pr }) => pr !== null)
    .map(({ pr_number: pr, pr_url: url, members, base, state }) => `- PR #${pr}${url ? `, ${url}` : ""}: ${count(members.length, "fix", "fixes")}, merging into \`${base}\`. Status: ${state}.`);
  const fork = isFork ? "It comes from a fork, so the crew can only report its bugs. It can't open a pull request with fixes." : undefined;
  mkdirSync(config.reportsDir, { recursive: true });
  replaceFile(
    join(config.reportsDir, `pr-${number}.md`),
    renderReport({ ...report, repository: config.github.repository, problems: withStatus, fixes: fixes.length > 0 ? fixes.join("\n") : fork })
  );
}

/** Brings the reports of all open PRs up to date after an agent worked on their bugs. */
export function updatePullRequestReports({ config, store }) {
  for (const { number, open } of store.sources()) if (open) writePullRequestReport({ config, store }, number);
}
