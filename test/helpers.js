import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { FindingsStore } from "../src/store.js";

export const GIT_ENV = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com"
};

/** The full path of a program in PATH, so that the tests run the same git every time. */
function findInPath(name) {
  const extensions = process.platform === "win32" ? [".exe", ".cmd"] : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const file = join(dir, `${name}${extension}`);
      if (existsSync(file)) return file;
    }
  }
  throw new Error(`${name} isn't in PATH`);
}

const GIT = findInPath("git");

export function git(cwd, ...args) {
  return execFileSync(GIT, args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_ENV }, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

const remove = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

export function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "nightshift-test-"));
  t.after(() => remove(dir));
  return dir;
}

export function tempStore(t, options) {
  const dir = mkdtempSync(join(tmpdir(), "nightshift-test-"));
  const store = new FindingsStore(join(dir, "findings.sqlite"), options);
  t.after(() => {
    store.close();
    remove(dir);
  });
  return store;
}

/**
 * Stands in for a crew that gets killed inside this process. After `kill()`, nothing it asks of the run store
 * ever answers, so it can't take its run back from the crew that replaces it. `runStore` itself keeps working.
 */
export function mortal(runStore) {
  let dead = false;
  const store = new Proxy(runStore, {
    get(target, name) {
      const value = target[name];
      if (typeof value !== "function") return value;
      return (...args) => (dead ? new Promise(() => {}) : value.apply(target, args));
    }
  });
  return { store, kill: () => (dead = true) };
}

/** A target repository with a bare origin and the given files on main. */
export function createRepo(dir, files) {
  const origin = join(dir, "origin.git");
  const repoPath = join(dir, "target");
  mkdirSync(repoPath, { recursive: true });
  git(dir, "init", "--quiet", "--bare", "--initial-branch=main", origin);
  git(repoPath, "init", "--quiet", "--initial-branch=main");
  for (const [name, contents] of Object.entries(files)) writeFileSync(join(repoPath, name), contents);
  git(repoPath, "add", "-A");
  git(repoPath, "commit", "--quiet", "-m", "Initial");
  git(repoPath, "remote", "add", "origin", origin);
  git(repoPath, "push", "--quiet", "origin", "main");
  return { origin, repoPath };
}

export const cve = { type: "cve", identity: { issue: "A1" }, detail: { message: "SQL injection", severity: "MAJOR" } };

/** Puts a finding in pending_gate, as the Fixer would leave it. */
export function pendingFinding(store, headSha = "a".repeat(40)) {
  const { id } = store.addFinding(cve);
  store.addFixBranch({ branch: id, sourcePr: null, base: null });
  return submitted(store, id, id, headSha);
}

/** Moves a new or retried finding through one attempt on a branch, up to pending_gate. */
export function submitted(store, id, branch, headSha) {
  const finding = store.get(id);
  const claimed = store.transition(finding, "in_progress", { patch: { attempt: finding.attempt + 1, branch, base_sha: "b".repeat(40) } });
  return store.transition(claimed, "pending_gate", { patch: { head_sha: headSha }, branchPatch: { head_sha: headSha, failure_context: null } });
}
