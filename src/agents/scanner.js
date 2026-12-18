import { detectFlakyTests } from "../flaky.js";
import { crewAgent } from "../omega.js";
import { diffScan, scanPorts } from "../portscan.js";

/**
 * Finds problems and stores each as a `new` finding. It never changes code or branches: tests run in
 * a throwaway worktree. One source failing doesn't stop the others; its error is saved and returned.
 *
 * Omega saves the run after each step, so a crash repeats only the step it interrupted. What the last
 * step needs from the earlier ones is therefore staged in the store, not kept in memory.
 */
export function createScanner({ config, store, sonar, git, log }) {
  const source = (id, description, setting, scan) => ({
    id,
    description,
    run: async () => {
      let created = 0;
      const add = (finding) => {
        const result = store.addFinding(finding);
        if (!result.created) return;
        created += 1;
        log(`scanner: new finding ${result.id}`);
      };
      if (!setting.value) {
        log(`scanner: skipped ${id}, ${setting.name} isn't set`);
        return { created };
      }
      try {
        await scan(add);
      } catch (error) {
        store.stageScan({ error: `${id}: ${error.message}` });
        log(`scanner: ${id} failed: ${error.message}`);
      }
      return { created };
    }
  });

  return crewAgent({
    id: "scanner",
    name: "Scanner",
    instructions: "Store open SonarQube issues, flaky tests and network exposure changes as findings, then hand them over.",
    handoffs: ["fixer", "gatekeeper"],
    steps: [
      {
        id: "start_scan",
        description: "Clear anything a scan that never finished left behind.",
        run: async () => {
          store.startScan();
          return {};
        }
      },
      source(
        "pull_sonar_issues",
        "Store open SonarQube Cloud issues as findings.",
        { name: "SONAR_TOKEN or SONAR_PROJECT_KEY", value: config.sonar.token && config.sonar.projectKey },
        async (add) => {
          for (const issue of await sonar.openIssues()) {
            add({
              type: "cve",
              identity: { project: config.sonar.projectKey, issue: issue.key },
              detail: {
                issue: issue.key,
                rule: issue.rule,
                severity: issue.severity,
                impacts: issue.impacts ?? [],
                message: issue.message,
                component: issue.component,
                line: issue.line ?? null,
                tags: issue.tags ?? []
              }
            });
          }
        }
      ),
      source(
        "detect_flaky_tests",
        "Run the test suite 5 times and store tests with mixed results as findings.",
        { name: "TARGET_REPO_PATH", value: config.repoPath },
        async (add) => {
          for (const { identity, passed, failed, message } of await detectFlakyTests(git, config.tests)) {
            add({ type: "flaky_test", identity, detail: { ...identity, passed, failed, failure: message.slice(0, 2000) } });
          }
        }
      ),
      source(
        "scan_ports",
        "Scan the target host and store changes since the last baseline as findings.",
        { name: "SCAN_TARGET_HOST", value: config.scan.host },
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
        }
      ),
      {
        // Last on purpose. A crash before this keeps the old baseline, so no change goes unreported.
        id: "save_baseline",
        description: "Save the port baseline and the last-run time, then name the agent to hand over to.",
        run: async () => {
          const errors = store.finishScan();
          const toFix = store.list("new", "retry", "in_progress").length;
          const toGate = store.list("pending_gate").length;
          log(`scanner: finished, ${toFix} finding(s) to fix, ${toGate} waiting for the quality gate`);
          if (toFix > 0) return { errors, handoff: { agent: "fixer", reason: `${toFix} finding(s) to fix`, payload: { findings: toFix } } };
          if (toGate > 0) return { errors, handoff: { agent: "gatekeeper", reason: `${toGate} finding(s) waiting for the quality gate`, payload: { findings: toGate } } };
          return { errors };
        }
      }
    ]
  });
}
