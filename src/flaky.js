import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rawOutput } from "./failure.js";
import { parseJUnit } from "./junit.js";
import { run, tail } from "./proc.js";

/** Identifies a test across runs. */
export const testKey = ({ suite, name, classname, file }) => JSON.stringify([suite, name, classname, file]);

/** The tests that the store knows to be flaky and that aren't fixed yet, as { id, suite, name, classname, file }. */
export const knownFlakyTests = (store) =>
  store
    .list()
    .filter(({ type, status }) => type === "flaky_test" && !["done", "dropped"].includes(status))
    .map(({ id, detail: { suite, name, classname, file } }) => ({ id, suite, name, classname, file }));

/** Runs the configured setup command, and refuses one whose output git would pick up as part of a fix. */
export async function setUpWorktree(git, dir, { setupCommand, timeoutMs }) {
  if (!setupCommand) return;
  const result = await run(setupCommand, [], { cwd: dir, shell: true, timeoutMs });
  if (result.code !== 0) throw new Error(`TEST_SETUP_COMMAND ${result.timedOut ? "timed out" : "failed"}: ${tail(result)}`);
  if (!(await git.isClean(dir))) {
    throw new Error("TEST_SETUP_COMMAND changed files that git doesn't ignore. Add them to the target repository's .gitignore.");
  }
}

/** Given one list of results per run, returns the tests that both passed and failed. */
export function findFlaky(runs) {
  const byTest = new Map();
  for (const results of runs) {
    // Two tests can share a name. Count such a group once per run: failed if any of them failed.
    const inThisRun = new Map();
    for (const { suite, name, classname, file, outcome, message } of results) {
      if (outcome === "skipped") continue;
      const identity = { suite, name, classname, file };
      const key = JSON.stringify(identity);
      if (inThisRun.get(key)?.outcome !== "failed") inThisRun.set(key, { identity, outcome, message });
    }
    for (const [key, { identity, outcome, message }] of inThisRun) {
      const entry = byTest.get(key) ?? { identity, passed: 0, failed: 0, message: "" };
      entry[outcome] += 1;
      entry.message ||= message;
      byTest.set(key, entry);
    }
  }
  return [...byTest.values()].filter(({ passed, failed }) => passed > 0 && failed > 0);
}

/** Runs the suite once in `dir`. `problem` says why there are no usable results, if there aren't. */
export async function runSuite(dir, { command, timeoutMs }) {
  const reportDir = mkdtempSync(join(tmpdir(), "nightshift-"));
  try {
    const report = join(reportDir, "report.xml");
    const result = await run(command.replaceAll("{report}", `"${report}"`), [], { cwd: dir, shell: true, timeoutMs });
    const found = existsSync(report) ? parseJUnit(readFileSync(report, "utf8")) : [];
    // A test file that crashes is reported under its path.
    const results = found.map((test) => ({ ...test, name: relativeTo(dir, test.name, test.name), file: relativeTo(dir, test.file) }));
    let problem;
    if (result.timedOut) problem = "timed out";
    else if (results.length === 0) problem = "reported no tests";
    return { results, problem, output: rawOutput(result) };
  } finally {
    rmSync(reportDir, { recursive: true, force: true });
  }
}

/** Runs the suite repeatedly in a throwaway worktree of the base branch. */
export async function detectFlakyTests(git, tests) {
  const dir = await git.addWorktree("scan", await git.fetchBase());
  try {
    await setUpWorktree(git, dir, tests);
    const runs = [];
    for (let index = 1; index <= tests.runs; index += 1) {
      const { results, problem, output } = await runSuite(dir, tests);
      if (problem !== undefined) throw new Error(`test run ${index} of ${tests.runs} ${problem}: ${output.slice(-1500)}`);
      runs.push(results);
    }
    return findFlaky(runs);
  } finally {
    await git.removeWorktree(dir);
  }
}

/** Worktree paths change every night, so a finding must not depend on them. `otherwise` is for text outside `dir`. */
function relativeTo(dir, file, otherwise) {
  const normal = file.replaceAll("\\", "/");
  for (const root of [dir, realpathSync.native(dir)]) {
    const prefix = `${root.replaceAll("\\", "/")}/`;
    if (normal.toLowerCase().startsWith(prefix.toLowerCase())) return normal.slice(prefix.length);
  }
  return otherwise ?? normal;
}
