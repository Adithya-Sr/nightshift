import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { knownFlakyTests } from "./flaky.js";
import { addCode, pathOf, reviewProblem } from "./problems.js";
import { CODE_REVIEW_SCHEMA, buildCodeReviewPrompt } from "./prompts.js";

const MAX_FILE_BYTES = 200_000;
const MAX_BATCH_BYTES = 80_000;
const MAX_BATCH_FILES = 25;
const MAX_FAILURES_IN_A_ROW = 2;

const SOURCE =
  /(\.(js|jsx|ts|tsx|mjs|cjs|mts|cts|vue|svelte|py|rb|php|java|kt|kts|scala|go|rs|c|h|cc|cpp|hpp|cs|swift|m|dart|lua|pl|ex|exs|sh|bash|ps1|sql|html|graphql|yml|yaml|tf)|(^|\/)Dockerfile)$/i;
const GENERATED = /(^|\/)(node_modules|vendor|third_party|dist|build|coverage|\.next)\/|\.min\.js$|(^|\/)pnpm-lock\.yaml$/i;

/** Neighbouring files go together, because they tend to work together. */
export function toBatches(files) {
  const batches = [];
  let bytes = 0;
  for (const file of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const current = batches.at(-1);
    if (current === undefined || current.length === MAX_BATCH_FILES || bytes + file.size > MAX_BATCH_BYTES) {
      batches.push([file]);
      bytes = file.size;
    } else {
      current.push(file);
      bytes += file.size;
    }
  }
  return batches;
}

/**
 * Has Tirion look for bugs in the whole base branch, a batch of files per run. A file is reviewed again only
 * when its content changes. At most `config.reviewRuns` batches run per scan; the next scan continues.
 */
export async function reviewCodebase({ config, store, git, tirionReview, log }) {
  const sha = await git.fetchBase();
  const source = (await git.listFiles(sha)).filter(({ path }) => SOURCE.test(path) && !GENERATED.test(path));
  const files = source.filter(({ size }) => size <= MAX_FILE_BYTES);
  const tooLarge = source.length - files.length;

  const current = new Set(files.map(({ path }) => path));
  const reviewed = store.reviewedFiles();
  store.forgetFiles([...reviewed.keys()].filter((path) => !current.has(path)));

  const batches = toBatches(files.filter(({ path, blob }) => reviewed.get(path) !== blob));
  const errors = [];
  let failuresInARow = 0;
  for (const [index, batch] of batches.slice(0, config.reviewRuns).entries()) {
    log(`scanner: Tirion is reviewing ${batch.length} file(s) of ${config.baseBranch}, batch ${index + 1} of ${batches.length}`);
    try {
      await reviewBatch(batch);
      failuresInARow = 0;
    } catch (error) {
      errors.push(`${batch[0].path} and ${batch.length - 1} more file(s): ${error.message}`);
      failuresInARow += 1;
      // One bad batch shouldn't block the rest, but a Tirion that can't run at all shouldn't be tried for each.
      if (failuresInARow === MAX_FAILURES_IN_A_ROW) break;
    }
  }

  const after = store.reviewedFiles();
  const left = files.filter(({ path, blob }) => after.get(path) !== blob).length;
  return {
    errors,
    complete: left === 0,
    note: [
      `has reviewed ${files.length - left} of ${files.length} source files. Its findings come from an AI, so confirm them before acting.`,
      ...(left > 0 ? [`The other ${left} will be tried on the next scan.`] : []),
      ...(tooLarge > 0 ? [`${tooLarge} file(s) are too large to review.`] : [])
    ].join(" ")
  };

  async function reviewBatch(batch) {
    const paths = new Set(batch.map(({ path }) => path));
    const open = store.listWithDocs().filter(({ status, present, source_pr: pr }) => pr === null && status !== "done" && present !== 0);
    const known = open.filter(({ type, detail }) => type === "code_bug" && paths.has(detail.file));
    const fromSonar = open.filter(({ detail }) => detail.component && paths.has(pathOf(detail.component)));

    let answer;
    let dir;
    try {
      dir = await git.addWorktree("review", sha);
      // In a file, not the prompt: Windows limits how long a command line can be. The random name can't clash with the repository.
      const listFile = `nightshift-${randomBytes(8).toString("hex")}.json`;
      const list = {
        files: [...paths],
        knownBugs: known.map(({ id, detail }) => ({ knownId: id, file: detail.file, line: detail.line, title: detail.title })),
        reportedByOtherTools: fromSonar.map(({ detail }) => ({ file: pathOf(detail.component), line: detail.line, message: detail.message }))
      };
      writeFileSync(join(dir, listFile), JSON.stringify(list, null, 2), { flag: "wx" });
      answer = await tirionReview(buildCodeReviewPrompt(listFile, knownFlakyTests(store)), CODE_REVIEW_SCHEMA, dir, `review of ${batch.length} file(s) of ${config.baseBranch}`, { kind: "code_review" });
    } finally {
      if (dir !== undefined) await git.removeWorktree(dir);
    }

    const bugs = [];
    for (const { knownId, ...bug } of answer.bugs) {
      const file = bug.file.replaceAll("\\", "/").replace(/^\.\//, "");
      if (!paths.has(file)) {
        log(`scanner: ignored a bug that Tirion reported outside the files it was given, in ${file}`);
        continue;
      }
      const detail = { ...bug, file };
      bugs.push({ knownId: known.some(({ id }) => id === knownId) ? knownId : undefined, detail, doc: reviewProblem(detail) });
    }
    await addCode(git, sha, bugs.map(({ doc }) => doc));
    // The bugs and the reviewed files commit together, so a crash repeats this batch or nothing.
    for (const id of store.saveCodeReview(batch, bugs)) log(`scanner: new finding ${id}`);
  }
}
