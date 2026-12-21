import { shorten } from "./failure.js";
import { runSuite, setUpWorktree, testKey } from "./flaky.js";
import { count } from "./markdown.js";

const failedTests = ({ results }) => results.filter(({ outcome }) => outcome === "failed");

/** Runs the suite on the commit a fix started from, in a worktree of its own. */
async function runBaseline(git, tests, baseSha) {
  const dir = await git.addWorktree("baseline", baseSha);
  try {
    await setUpWorktree(git, dir, tests);
    return await runSuite(dir, tests);
  } catch (error) {
    return { results: [], problem: `couldn't start: ${error.message}` };
  } finally {
    await git.removeWorktree(dir);
  }
}

/**
 * Runs the test suite on a fix in `dir`. Failures of tests in `flaky` don't count, and neither do tests that already
 * failed before the fix. `own` is the test that the fix is for, if it's for a flaky one: that one has to pass.
 * Returns { status, reason, output, results }, with the status "passed", "failed", or "unknown" if the suite can't run at all.
 */
export async function verifyFix({ git, tests, dir, baseSha, flaky, own }) {
  const ownKey = own && testKey(own);
  const excused = new Set(flaky.map(testKey));
  excused.delete(ownKey);

  const after = await runSuite(dir, tests);
  const { output } = after;
  const suspects = failedTests(after).filter((test) => !excused.has(testKey(test)));
  const { results } = after;
  if (after.problem === undefined && suspects.length === 0) return { status: "passed", results };

  // Only now, because it costs a second run of the suite.
  const before = await runBaseline(git, tests, baseSha);
  if (after.problem !== undefined) {
    if (before.problem !== undefined) return { status: "unknown", reason: `the test run ${after.problem}`, output, results };
    return { status: "failed", reason: `test failed: the test run ${after.problem}`, output, results };
  }
  const failedBefore = new Set(failedTests(before).map(testKey));
  failedBefore.delete(ownKey);
  const caused = suspects.filter((test) => !failedBefore.has(testKey(test)));
  if (caused.length === 0) return { status: "passed", results };
  const others = caused.length === 1 ? "" : ` and ${count(caused.length - 1, "more test")}`;
  return { status: "failed", reason: `test failed: ${shorten(caused[0].name, 150)}${others}`, output };
}
