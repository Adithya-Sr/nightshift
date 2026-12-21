import { reviewCodebase } from "../code-review.js";
import { detectFlakyTests } from "../flaky.js";
import { checkedPlaces, describeChecked } from "../fix-prs.js";
import { releaseHeldFindings } from "../guardrails.js";
import { count } from "../markdown.js";
import { crewAgent } from "../omega.js";
import { diffScan, scanPorts } from "../portscan.js";
import { reportPullRequests } from "../pr-reports.js";
import { addCode, hotspotProblem, issueProblem } from "../problems.js";
import { UNTIMED } from "../shift.js";

/**
 * Finds problems and stores each as a `new` finding. It never changes code or branches: tests run in
 * a throwaway worktree. One source failing doesn't stop the others; its error is saved and returned.
 *
 * Omega saves the run after each step, so a crash repeats only the step it interrupted. What the last
 * step needs from the earlier ones is therefore staged in the store, not kept in memory.
 */
export function createScanner(ctx) {
  const { config, store, sonar, git, log, logError = log, shift = UNTIMED, now = () => new Date() } = ctx;

  /**
   * A step that checks one thing. `scan` returns a `note` for the report on how far it got, `complete: false`
   * if it has more to do, and any `errors` that didn't stop it.
   */
  const source = (id, description, setting, scan) => ({
    id,
    description,
    run: async () => {
      const finish = (check) => {
        store.setScanState(`check_${id}`, check);
        return { summary: check.note, skipped: check.skipped ?? false };
      };
      const add = (finding) => {
        const result = store.addFinding(finding);
        if (result.created) log(`scanner: new finding ${result.id}`);
        return result.id;
      };
      const fail = (message) => {
        store.stageScan({ error: `${id}: ${message}` });
        logError(`scanner: ${id} failed: ${message}`);
      };
      if (!setting.value) {
        log(`scanner: skipped ${id}, ${setting.missing}`);
        return finish({ complete: false, skipped: true, note: `skipped, because ${setting.missing}.` });
      }
      try {
        const { note, complete = true, errors = [] } = await scan(add);
        errors.forEach(fail);
        return finish({ complete: complete && errors.length === 0, note: [note, ...errors.map((error) => `Failed: ${error}`)].join(" ") });
      } catch (error) {
        fail(error.message);
        return finish({ complete: false, note: `failed on the latest scan: ${error.message}` });
      }
    }
  });

  const sonarSetting = { missing: "SONAR_TOKEN or SONAR_PROJECT_KEY isn't set", value: config.sonar.token && config.sonar.projectKey };

  /** Saves what the report shows for Sonar's findings. The code around them is a bonus, so a git error doesn't stop it. */
  const saveSonarDocs = async (type, docs) => {
    if (config.repoPath && docs.length > 0) {
      try {
        await addCode(git, await git.fetchBase(), docs.map(({ doc }) => doc));
      } catch (error) {
        log(`scanner: the report won't show code for Sonar's findings: ${error.message}`);
      }
    }
    store.saveDocs(type, docs);
  };

  return crewAgent({
    id: "scanner",
    name: "Scanner",
    instructions: "Store open SonarQube issues and hotspots, bugs from a code review, flaky tests and network exposure changes as findings, do the same for the bugs in each pull request and report them, then hand the findings over.",
    handoffs: ["fixer", "gatekeeper"],
    steps: [
      {
        id: "start_scan",
        description: "Clear anything a scan that never finished left behind.",
        run: async () => {
          store.startScan();
          return { summary: "Ready for a new scan." };
        }
      },
      source(
        "pull_sonar_issues",
        "Store open SonarQube Cloud issues as findings.",
        sonarSetting,
        async (add) => {
          const found = [];
          for (const issue of await sonar.openIssues()) {
            const id = add({
              type: "cve",
              identity: { project: config.sonar.projectKey, issue: issue.key },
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
            found.push({ id, issue });
          }
          const rules = new Map();
          const docs = [];
          for (const { id, issue } of found) {
            if (!rules.has(issue.rule)) rules.set(issue.rule, await sonar.rule(issue.rule, issue.organization));
            docs.push({ id, doc: issueProblem(issue, rules.get(issue.rule), sonar.pageFor("issues", issue.key)) });
          }
          await saveSonarDocs("cve", docs);
          return { note: `${docs.length} open, of the types ${config.sonar.issueTypes}. Line numbers are from Sonar's latest analysis.` };
        }
      ),
      source("pull_sonar_hotspots", "Store SonarQube Cloud security hotspots that nobody has reviewed as findings.", sonarSetting, async (add) => {
        const docs = [];
        for (const hotspot of await sonar.openHotspots()) {
          const id = add({
            type: "hotspot",
            identity: { project: config.sonar.projectKey, hotspot: hotspot.key },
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
          docs.push({ id, doc: hotspotProblem(hotspot, sonar.pageFor("hotspots", hotspot.key)) });
        }
        await saveSonarDocs("hotspot", docs);
        return { note: `${docs.length} waiting for a review.` };
      }),
      source(
        "detect_flaky_tests",
        "Run the test suite 5 times and store tests with mixed results as findings.",
        { missing: "TARGET_REPO_PATH isn't set", value: config.repoPath },
        async (add) => {
          const flaky = await detectFlakyTests(git, config.tests);
          for (const { identity, passed, failed, message } of flaky) {
            add({ type: "flaky_test", identity, detail: { ...identity, passed, failed, failure: message.slice(0, 2000) } });
          }
          return { note: `ran the tests ${config.tests.runs} times and saw ${flaky.length} with mixed results. One that rarely fails can be missed.` };
        }
      ),
      source(
        "scan_ports",
        "Scan the target host and store changes since the last baseline as findings.",
        { missing: "SCAN_TARGET_HOST isn't set", value: config.scan.host },
        async (add) => {
          const diff = diffScan(store.getScanState("port_baseline"), await scanPorts(config.scan));
          for (const change of diff.changes) {
            add({ type: "attack_surface", identity: { host: config.scan.host, ...change }, detail: { host: config.scan.host, ...change } });
          }
          if (diff.first) {
            const open = Object.entries(diff.baseline.services).map(([port, { service }]) => `${port} ${service}`);
            log(`scanner: first scan of ${config.scan.host}, saving its open ports as the baseline: ${open.join(", ") || "none"}`);
          }
          store.stageScan({ baseline: diff.baseline });
          return { note: diff.first ? "saved the open ports as the baseline. Later scans report what changed." : `saw ${diff.changes.length} change(s) since the scan before.` };
        }
      ),
      source(
        // After Sonar's steps, so Tirion can leave out what Sonar already reported.
        "review_codebase",
        "Have Tirion review the files that are new or changed since their last review, and store the bugs as findings.",
        { missing: config.repoPath ? "CODE_REVIEW_RUNS is 0" : "TARGET_REPO_PATH isn't set", value: config.repoPath && config.reviewRuns > 0 },
        () => reviewCodebase(ctx)
      ),
      source(
        "report_pull_requests",
        "Check each pull request, write a Markdown report of its bugs, and store them as findings.",
        { missing: "GITHUB_TOKEN, GITHUB_REPOSITORY or TARGET_REPO_PATH isn't set", value: config.github.token && config.github.repository && config.repoPath },
        async () => {
          const startedAt = now().toISOString();
          const { errors } = await reportPullRequests(ctx);
          return { note: describeChecked(checkedPlaces(store, startedAt)), errors };
        }
      ),
      ...(config.guardrails
        ? []
        : [
            {
              // After every source, so findings that are gone by now aren't released.
              id: "release_held_findings",
              description: "Guardrails are off: put findings held for a person, and failed fixes with attempts left, back to work.",
              run: async () => ({ summary: `Guardrails are off. Released ${count(releaseHeldFindings(ctx), "held finding")}.` })
            }
          ]),
      {
        // Last on purpose. A crash before this keeps the old baseline, so no change goes unreported.
        id: "save_baseline",
        description: "Save the port baseline and the last-run time, then name the agent to hand over to.",
        run: async () => {
          const errors = store.finishScan();
          const toFix = store.list("new", "retry", "in_progress").length;
          const toGate = store.list("pending_gate").length;
          log(`scanner: finished, ${toFix} finding(s) to fix, ${toGate} waiting for the quality gate`);
          if (toFix > 0) return { errors, handoff: { agent: "fixer", reason: `${count(toFix, "finding")} to fix`, payload: { findings: toFix } } };
          if (toGate > 0) return { errors, handoff: { agent: "gatekeeper", reason: `${count(toGate, "finding")} waiting for the quality gate`, payload: { findings: toGate } } };
          // Not open work, but someone may have merged the pull request on GitHub since.
          const toApprove = store.list("awaiting_approval").length;
          if (toApprove > 0) return { errors, handoff: { agent: "gatekeeper", reason: `${count(toApprove, "fix", "fixes")} waiting for approval`, payload: { findings: toApprove } } };
          if (shift.timed) return { errors, handoff: { agent: "gatekeeper", reason: "nothing to fix until the next scan", payload: { findings: 0 } } };
          return { errors, summary: "Nothing to fix or to check." };
        }
      }
    ]
  });
}
