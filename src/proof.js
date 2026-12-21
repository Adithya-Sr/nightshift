import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runSuite, setUpWorktree } from "./flaky.js";
import { pathOf } from "./problems.js";

// A proof-of-exploit fix: Tirion first adds a test that reproduces the problem, then fixes it. The crew checks that the
// test fails on the commit the fix started from and passes on the fix. A finding's `proof` is one of
//   { status: "proven", text }              the test failed before the fix and passes on it
//   { status: "skipped", reason }           a test makes no sense for this finding
//   { status: "not_reproduced", reason }    no test failed before the fix, so the fix wasn't pushed

/** Every proof test's name starts with this. */
export const PROOF_PREFIX = "nightshift:";
/** The note of a finding whose problem no test could reproduce. */
export const NOT_REPRODUCED = "couldn't reproduce: the finding may be wrong";

const SONAR_TYPES = new Set([undefined, "VULNERABILITY", "BUG"]);

// Files whose problems a test can't show.
const UNTESTABLE = [
  [/(^|\/)\.github\//i, "it's in GitHub's repository settings or Actions"],
  [/\.(css|scss|sass|less)$/i, "it's in a style sheet"],
  [/(^|\/)package(-lock)?\.json$|\.lock$|(^|\/)(go\.sum|requirements[^/]*\.txt)$/i, "it's a dependency version"],
  [/(^|\/)Dockerfile$|(^|\/)docker-compose[^/]*$|\.(ya?ml|toml|ini|tf|conf)$/i, "it's in configuration"],
  [/\.(md|txt|svg)$/i, "it's in documentation or an image"]
];

const fileOf = ({ detail }) => detail.file ?? (detail.component && pathOf(detail.component));

/**
 * Whether a fix of `finding` needs a proof: undefined when proofs don't apply to it at all, `{ skip: reason }` when a
 * test makes no sense, else `{ run: true }`. Only vulnerabilities and bugs get one, from Sonar or from Tirion's review.
 */
export function proofPlan(finding, enabled) {
  if (!enabled) return undefined;
  const isBug = finding.type === "code_bug" || (finding.type === "cve" && SONAR_TYPES.has(finding.detail.issueType));
  if (!isBug) return undefined;
  const file = fileOf(finding);
  if (!file) return { skip: "it isn't in one file" };
  const untestable = UNTESTABLE.find(([pattern]) => pattern.test(file));
  return untestable === undefined ? { run: true } : { skip: untestable[1] };
}

/** Whether a test from a JUnit report is a proof test, by its own name or that of a suite around it. */
export const isProofTest = ({ name, suite = "" }) => [name, ...suite.split(" > ")].some((part) => part.trim().startsWith(PROOF_PREFIX));

/** The files of a fix in `dir` that hold a proof test that wasn't there at `baseSha`, as [{ path, text }]. */
export async function findProofFiles(git, dir, baseSha) {
  const files = [];
  for (const path of await git.changedFiles(dir, baseSha)) {
    const full = join(dir, path);
    if (!existsSync(full)) continue;
    const text = readFileSync(full, "utf8");
    if (!text.includes(PROOF_PREFIX)) continue;
    const before = await git.readLines(baseSha, path);
    if (before?.join("\n").includes(PROOF_PREFIX)) continue;
    files.push({ path, text });
  }
  return files;
}

/** Runs the test suite on `baseSha` with only the proof's files copied in, in a worktree of its own. */
export async function runOnBase({ git, tests, baseSha, files }) {
  const dir = await git.addWorktree("proof", baseSha);
  try {
    // Before the files are copied: the setup refuses to leave files that git would see.
    await setUpWorktree(git, dir, tests);
    for (const { path, text } of files) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return await runSuite(dir, tests);
  } finally {
    await git.removeWorktree(dir);
  }
}

/** Why the proof tests in a run on the base commit don't reproduce the problem, or undefined if they do. */
export function notReproducedOnBase({ results, problem }) {
  const proofs = results.filter(isProofTest);
  if (proofs.length === 0) return problem === undefined ? `the ${PROOF_PREFIX} test didn't run on the base commit` : `the test run on the base commit ${problem}`;
  if (!proofs.some(({ outcome }) => outcome === "failed")) return `the ${PROOF_PREFIX} test passed on the base commit`;
  return undefined;
}

/** Why the proof tests in a run on the fix don't pass, or undefined if they do. */
export function notPassingOnFix(results) {
  const proofs = results.filter(isProofTest);
  if (proofs.length === 0) return `the ${PROOF_PREFIX} test didn't run on the fix`;
  return proofs.some(({ outcome }) => outcome !== "passed") ? `the ${PROOF_PREFIX} test doesn't pass on the fix` : undefined;
}

/** How the proof reads in reports and pull requests. `gate` is the last quality gate result, if there is one. */
export function proofText(proof, { status } = {}, gate = undefined) {
  if (!proof) return undefined;
  if (proof.status === "skipped") return `proof skipped: ${proof.reason}`;
  if (proof.status === "not_reproduced") return `couldn't reproduce: ${proof.reason}`;
  let sonar = "pending";
  if (status === "done" || status === "awaiting_approval" || gate === "PASS") sonar = "✅";
  else if (gate === "FAIL") sonar = "❌";
  return `reproduced ❌ -> fixed ✅ -> Sonar gate ${sonar}`;
}

/** An AI review's bug that no test could reproduce may not be real. */
export const isUnconfirmed = ({ type, proof }) => type === "code_bug" && proof?.status === "not_reproduced";

/** A problem for a report, with its finding's proof and, if it's unconfirmed, a title that says so. */
export function withProof(problem, finding, gate) {
  const proof = proofText(finding.proof, finding, gate);
  const title = isUnconfirmed(finding) ? `${problem.title} (unconfirmed)` : problem.title;
  return { ...problem, title, ...(proof === undefined ? {} : { proof }) };
}
