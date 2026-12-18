import { detectFlakyTests } from "../flaky.js";
import { diffScan, scanPorts } from "../portscan.js";
import { runAgent } from "../workflow.js";

/**
 * Finds problems and stores each as a `new` finding. It never changes code or branches: tests run in
 * a throwaway worktree. One source failing doesn't stop the others; its error is returned and saved.
 */
export async function runScanner({ config, store, sonar, git, log }) {
  const errors = [];
  let baseline;
  let created = 0;

  const add = (finding) => {
    const result = store.addFinding(finding);
    if (result.created) {
      created += 1;
      log(`scanner: new finding ${result.id}`);
    }
  };
  const source = (id, description, setting, scan) => ({
    id,
    description,
    run: async () => {
      if (!setting.value) {
        log(`scanner: skipped ${id}, ${setting.name} isn't set`);
        return;
      }
      try {
        await scan();
      } catch (error) {
        errors.push(`${id}: ${error.message}`);
        log(`scanner: ${id} failed: ${error.message}`);
      }
    }
  });

  await runAgent({
    id: "scanner",
    name: "Scanner",
    steps: [
      source(
        "pull_sonar_issues",
        "Store open SonarQube Cloud issues as findings.",
        { name: "SONAR_TOKEN or SONAR_PROJECT_KEY", value: config.sonar.token && config.sonar.projectKey },
        async () => {
          for (const issue of await sonar.openIssues()) {
            add({
              type: "cve",
              identity: { project: config.sonar.projectKey, issue: issue.key },
              detail: {
                issue: issue.key,
                rule: issue.rule,
                severity: issue.severity,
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
        async () => {
          for (const { identity, passed, failed, message } of await detectFlakyTests(git, config.tests)) {
            add({ type: "flaky_test", identity, detail: { ...identity, passed, failed, failure: message.slice(0, 2000) } });
          }
        }
      ),
      source(
        "scan_ports",
        "Scan the target host and store changes since the last baseline as findings.",
        { name: "SCAN_TARGET_HOST", value: config.scan.host },
        async () => {
          const diff = diffScan(store.getScanState("port_baseline"), await scanPorts(config.scan));
          for (const change of diff.changes) {
            add({ type: "attack_surface", identity: { host: config.scan.host, ...change }, detail: { host: config.scan.host, ...change } });
          }
          if (diff.first) {
            const open = Object.entries(diff.baseline.services).map(([port, { service }]) => `${port} ${service}`);
            log(`scanner: first scan of ${config.scan.host}, saving its open ports as the baseline: ${open.join(", ") || "none"}`);
          }
          baseline = diff.baseline;
        }
      ),
      {
        // Last on purpose. A crash before this repeats the scan against the old baseline, and the
        // content hash drops the repeats.
        id: "save_baseline",
        description: "Save the port baseline and the last-run time.",
        run: async () => store.finishScan({ baseline, errors })
      }
    ]
  });
  log(`scanner: finished, ${created} new finding(s)`);
  return { created, errors };
}
