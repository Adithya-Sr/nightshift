import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { replaceFile } from "./log.js";
import { renderReport } from "./markdown.js";
import { addCode, hotspotProblem, issueProblem, reviewProblem } from "./problems.js";
import { REVIEW_SCHEMA, buildReviewPrompt } from "./prompts.js";
import { isSameCommit } from "./sonar.js";

const DAY_MS = 86_400_000;
const MAX_LOOKBACK_DAYS = 7;

/**
 * Writes reports/pr-<number>.md for every open pull request, and for those closed since the last time.
 * Tirion reviews a commit once: its answer is saved before the report is written, so neither a crash nor an
 * unchanged PR costs a second run. Sonar is asked every time, because an issue can be resolved without a commit.
 */
export async function reportPullRequests({ config, store, sonar, github, git, tirionReview, log }) {
  const startedAt = new Date();
  const saved = store.getScanState("pr_reports_since");
  // The limit stops a closed PR that can never be checked from being retried forever.
  const since = saved === undefined ? undefined : new Date(Math.max(Date.parse(saved), startedAt.getTime() - MAX_LOOKBACK_DAYS * DAY_MS));
  const pulls = await github.pullRequestsToReport(since);
  const rules = new Map();
  const errors = [];

  const check = async (name, pull, work) => {
    try {
      return { name, ...(await work()) };
    } catch (error) {
      errors.push(`PR #${pull.number}, ${name}: ${error.message}`);
      log(`scanner: PR #${pull.number}, ${name} failed: ${error.message}`);
      return { name, complete: false, note: `failed: ${error.message}`, problems: [] };
    }
  };

  const ruleFor = async ({ rule, organization }) => {
    if (!rules.has(rule)) rules.set(rule, await sonar.rule(rule, organization));
    return rules.get(rule);
  };

  const askSonar = async (pull) => {
    if (!config.sonar.token || !config.sonar.projectKey) return { complete: false, note: "SONAR_TOKEN or SONAR_PROJECT_KEY isn't set.", problems: [] };
    const found = await sonar.pullRequestProblems(pull.number);
    if (found === undefined) return { complete: false, note: "hasn't analysed this pull request yet.", problems: [] };

    const problems = [];
    for (const issue of found.issues) problems.push(issueProblem(issue, await ruleFor(issue), sonar.pageFor("issues", issue.key, pull.number)));
    for (const hotspot of found.hotspots) problems.push(hotspotProblem(hotspot, sonar.pageFor("hotspots", hotspot.key, pull.number)));
    const complete = isSameCommit(found.sha, pull.head.sha);
    return { complete, note: complete ? "analysed this commit." : `has only analysed an older commit (${found.sha || "unknown"}), so line numbers can be off.`, problems };
  };

  const askTirion = async (pull) => {
    const { sha } = pull.head;
    let review = store.getReview(pull.number, sha);
    if (review === undefined) {
      let dir;
      try {
        dir = await git.addWorktree(`pr-${pull.number}`, sha);
        const diffFile = await git.writeDiff(dir, pull.base.sha, sha);
        log(`scanner: PR #${pull.number}, Tirion is reviewing ${sha.slice(0, 12)}`);
        review = await tirionReview(buildReviewPrompt(pull, diffFile), REVIEW_SCHEMA, dir);
        store.saveReview(pull.number, sha, review);
      } finally {
        if (dir !== undefined) await git.removeWorktree(dir);
      }
    }
    return { complete: true, note: "reviewed this commit. Its findings come from an AI, so confirm them before acting.", problems: review.bugs.map(reviewProblem), summary: review.summary };
  };

  mkdirSync(config.reportsDir, { recursive: true });
  for (const pull of pulls) {
    try {
      await git.fetchPullRequest(pull.number);
      const checks = [await check("SonarQube Cloud", pull, () => askSonar(pull)), await check("Tirion", pull, () => askTirion(pull))];
      const problems = checks.flatMap((result) => result.problems);
      await addCode(git, pull.head.sha, problems);
      const { summary } = checks[1];
      const report = renderReport({ pull, repository: config.github.repository, summary, checks, problems, at: startedAt.toISOString() });
      replaceFile(join(config.reportsDir, `pr-${pull.number}.md`), report);
      log(`scanner: PR #${pull.number}, ${problems.length} problem(s), see reports/pr-${pull.number}.md`);
    } catch (error) {
      errors.push(`PR #${pull.number}: ${error.message}`);
      log(`scanner: PR #${pull.number} failed: ${error.message}`);
    }
  }
  // After an error, the next run looks back as far as this one did, so a PR closed meanwhile still gets its report.
  if (errors.length === 0 || saved === undefined) store.setScanState("pr_reports_since", startedAt.toISOString());
  return { errors };
}
