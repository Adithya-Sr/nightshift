import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { run } from "./proc.js";
import { acquireCrewLock } from "./store.js";

// `npm run refresh`: forgets everything the crew knows, so that it can analyse a project afresh. That is all of
// .nightshift/: the findings store (findings, their history, fix branches, reviews, scan state and Tirion's costs),
// Omega's durable runs and Omega's memory of lessons, and the worktrees. Reports and logs are kept.

const LOCK = "crew.lock";

/** What a refresh deletes: every entry of the data folder except the crew lock and its journal. */
export function dataToForget(dataDir) {
  if (!existsSync(dataDir)) return [];
  return readdirSync(dataDir)
    .filter((name) => name !== LOCK && !name.startsWith(`${LOCK}-`))
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Deletes the crew's data while holding the crew lock, so that no crew is running. `confirm(names)` is asked first and
 * nothing is deleted unless it returns true. Returns the names deleted, or undefined if it wasn't confirmed.
 */
export async function refreshData({ config, confirm }) {
  const release = acquireCrewLock(config.dataDir);
  try {
    const names = dataToForget(config.dataDir);
    if (names.length === 0) return [];
    if (!(await confirm(names))) return undefined;
    for (const name of names) rmSync(join(config.dataDir, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    // The worktrees were in the data folder. Git still lists them in the target repository until they're pruned.
    if (config.repoPath && existsSync(join(config.repoPath, ".git"))) await run("git", ["worktree", "prune"], { cwd: config.repoPath });
    return names;
  } finally {
    release();
  }
}
