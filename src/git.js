import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { run, tail } from "./proc.js";

/** Works on the target repository through throwaway worktrees, so its own checkout is never touched. */
export class GitRepo {
  constructor({ repoPath, baseBranch, dataDir }) {
    this.repoPath = repoPath;
    this.baseBranch = baseBranch;
    this.worktreesDir = join(dataDir, "worktrees");
  }

  #run(args, cwd = this.repoPath) {
    return run("git", ["-c", "core.longpaths=true", ...args], {
      cwd,
      // Fail instead of waiting for a password nobody is awake to type.
      env: { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" }
    });
  }

  async #git(args, cwd) {
    const result = await this.#run(args, cwd);
    if (result.code !== 0) throw new Error(`git ${args[0]} failed: ${tail(result)}`);
    return result.stdout.trim();
  }

  async #resolve(ref) {
    const result = await this.#run(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return result.code === 0 ? result.stdout.trim() : undefined;
  }

  /** Fetches and returns the tip of the base branch. */
  async fetchBase() {
    await this.#git(["fetch", "--prune", "origin"]);
    const sha = await this.#resolve(`refs/remotes/origin/${this.baseBranch}`);
    if (sha === undefined) throw new Error(`origin has no branch named ${this.baseBranch}`);
    return sha;
  }

  /**
   * Returns the commit an attempt starts from: the pushed branch if it holds earlier fixes, else `base`. The local
   * branch is set to it, so any later commit on that branch was made by this attempt. Undefined if `base` is gone.
   */
  async startAttempt(branch, base = this.baseBranch) {
    await this.fetchBase();
    const start = (await this.#resolve(`refs/remotes/origin/${branch}`)) ?? (await this.#resolve(`refs/remotes/origin/${base}`));
    if (start === undefined) return undefined;
    await this.#git(["update-ref", `refs/heads/${branch}`, start]);
    return start;
  }

  /** The branch tip if it holds commits made after `baseSha`. */
  async finishedCommit(branch, baseSha) {
    const tip = await this.#resolve(`refs/heads/${branch}`);
    if (tip === undefined || tip === baseSha) return undefined;
    const ancestry = await this.#run(["merge-base", "--is-ancestor", baseSha, tip]);
    return ancestry.code === 0 ? tip : undefined;
  }

  /** Each worktree gets a new path, so a Tirion process orphaned by a crash can't write into a later run. */
  async addWorktree(label, sha) {
    mkdirSync(this.worktreesDir, { recursive: true });
    const dir = join(this.worktreesDir, `${label}-${randomBytes(4).toString("hex")}`);
    await this.#git(["worktree", "add", "--detach", dir, sha]);
    return dir;
  }

  /** Fetches a PR's commits, including one from a fork, without creating a branch. */
  async fetchPullRequest(number) {
    await this.fetchBase();
    await this.#git(["fetch", "origin", `refs/pull/${number}/head`]);
  }

  /**
   * Writes what a PR changes, from where it left its base, into a file in `dir` and returns the file's name.
   * The name is random so that the PR can't contain a link with that name pointing somewhere else.
   */
  async writeDiff(dir, baseSha, headSha) {
    const name = `nightshift-${randomBytes(8).toString("hex")}.diff`;
    await this.#git(["diff", `--output=${join(dir, name)}`, `${baseSha}...${headSha}`]);
    return name;
  }

  /** Every regular file in a commit, as { path, blob, size }. `blob` changes exactly when the content does. */
  async listFiles(sha) {
    const entries = (await this.#git(["ls-tree", "-r", "-l", "-z", sha])).split("\0").filter(Boolean);
    const files = [];
    for (const entry of entries) {
      const match = /^(\d+) \w+ (\w+) +(\d+|-)\t([\s\S]+)$/.exec(entry);
      if (!match) throw new Error("git ls-tree gave a file list that can't be read");
      const [, mode, blob, size, path] = match;
      if (mode.startsWith("100")) files.push({ path, blob, size: Number(size) });
    }
    return files;
  }

  /** A file's lines as of a commit, or undefined if it isn't there. */
  async readLines(sha, path) {
    const result = await this.#run(["show", `${sha}:${path}`]);
    return result.code === 0 ? result.stdout.split(/\r?\n/) : undefined;
  }

  /** Best effort: a file still open on Windows can block removal, and the next run tries again. */
  async removeWorktree(dir) {
    await this.#run(["worktree", "remove", "--force", dir]);
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      return;
    }
    await this.#run(["worktree", "prune"]);
  }

  async removeLeftoverWorktrees() {
    let names;
    try {
      names = readdirSync(this.worktreesDir);
    } catch {
      return;
    }
    for (const name of names) await this.removeWorktree(join(this.worktreesDir, name));
  }

  /** The paths that the commit checked out in `dir` changes since `baseSha`. */
  async changedFiles(dir, baseSha) {
    return (await this.#git(["diff", "--name-only", "--no-renames", "-z", baseSha, "HEAD"], dir)).split("\0").filter(Boolean);
  }

  async isClean(dir) {
    return (await this.#git(["status", "--porcelain"], dir)) === "";
  }

  /**
   * Commits everything in the worktree as one commit on top of `baseSha`, then points the branch at
   * it. The branch moves last, so a branch with commits always means the fix was finished.
   * Returns undefined when nothing changed. `verify` runs in between: if it throws, the branch stays where it was,
   * and files that it leaves in the worktree aren't part of the commit.
   */
  async commitFix(dir, branch, baseSha, message, verify = async () => {}) {
    await this.#git(["checkout", "--detach"], dir);
    await this.#git(["reset", "--soft", baseSha], dir);
    await this.#git(["add", "-A"], dir);
    const diff = await this.#run(["diff", "--cached", "--quiet", baseSha], dir);
    if (diff.code === 0) return undefined;
    if (diff.code !== 1) throw new Error(`git diff failed: ${tail(diff)}`);
    await this.#git(["commit", "-m", message], dir);
    const sha = await this.#git(["rev-parse", "HEAD"], dir);
    await verify();
    await this.#git(["update-ref", `refs/heads/${branch}`, sha, baseSha]);
    return sha;
  }

  /** Never forces. Pushing a commit that is already there succeeds and changes nothing. */
  async push(branch, sha) {
    await this.#git(["push", "origin", `${sha}:refs/heads/${branch}`]);
  }
}
