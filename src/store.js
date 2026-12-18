import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const FINDING_TYPES = ["cve", "flaky_test", "attack_surface"];

// Every status change the crew may make. Anything else is a bug and throws.
const ALLOWED = {
  new: ["in_progress", "needs_human"],
  retry: ["in_progress", "needs_human"],
  in_progress: ["pending_gate", "failed"],
  pending_gate: ["done", "retry", "needs_human"],
  failed: ["retry"],
  needs_human: ["retry"],
  done: []
};

const PATCHABLE = ["risk", "attempt", "failed_gates", "failure_context", "branch", "base_sha", "head_sha", "pr_number"];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS findings (
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('cve', 'flaky_test', 'attack_surface')),
  detected_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  detail TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN
    ('new', 'in_progress', 'pending_gate', 'retry', 'failed', 'done', 'needs_human')),
  risk TEXT CHECK (risk IN ('low', 'high')), -- NULL until triage
  attempt INTEGER NOT NULL DEFAULT 0,
  failed_gates INTEGER NOT NULL DEFAULT 0,
  failure_context TEXT,
  branch TEXT,
  base_sha TEXT,
  head_sha TEXT,
  pr_number INTEGER,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gate_polls (
  finding_id TEXT NOT NULL REFERENCES findings(id),
  attempt INTEGER NOT NULL,
  branch TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  started_at TEXT NOT NULL,
  last_polled_at TEXT NOT NULL,
  last_result TEXT NOT NULL,
  PRIMARY KEY (finding_id, attempt)
);
CREATE TABLE IF NOT EXISTS transitions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  finding_id TEXT NOT NULL REFERENCES findings(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  at TEXT NOT NULL,
  note TEXT
);
CREATE TABLE IF NOT EXISTS scan_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`; // scan_state holds port_baseline, last_run, scan_draft and schedule, each as JSON.

/** JSON with sorted keys, so equal content always hashes the same. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function contentHash(type, identity) {
  return createHash("sha256").update(`${type}\n${canonical(identity)}`).digest("hex");
}

export class FindingsStore {
  #db;
  #clock;
  #onTransition;

  constructor(path, { clock = () => new Date().toISOString(), onTransition = () => {} } = {}) {
    mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#clock = clock;
    this.#onTransition = onTransition;
    // FULL makes each commit reach the disk before the call returns.
    this.#db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
    this.#db.exec(SCHEMA);
    // Stores created before triage existed don't have the risk column yet.
    this.#transaction(() => {
      const columns = this.#db.prepare("SELECT name FROM pragma_table_info('findings')").all();
      if (!columns.some(({ name }) => name === "risk")) this.#db.exec("ALTER TABLE findings ADD COLUMN risk TEXT CHECK (risk IN ('low', 'high'))");
    });
  }

  close() {
    this.#db.close();
  }

  #transaction(work) {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  #recordTransition(id, from, to, attempt, at, note) {
    this.#db
      .prepare("INSERT INTO transitions (finding_id, from_status, to_status, attempt, at, note) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, from, to, attempt, at, note ?? null);
  }

  /**
   * Adds a finding unless one with the same content hash exists, whatever its status.
   * `identity` holds only the stable facts: anything that varies between runs belongs in `detail`.
   */
  addFinding({ type, identity, detail }) {
    const hash = contentHash(type, identity);
    const id = `${type.replaceAll("_", "-")}-${hash.slice(0, 12)}`;
    const now = this.#clock();
    const created = this.#transaction(() => {
      const { changes } = this.#db
        .prepare(
          `INSERT INTO findings (id, content_hash, type, detected_at, last_seen_at, detail, status, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'new', ?) ON CONFLICT (content_hash) DO NOTHING`
        )
        .run(id, hash, type, now, now, JSON.stringify(detail), now);
      if (Number(changes) === 0) {
        this.#db.prepare("UPDATE findings SET last_seen_at = ? WHERE content_hash = ?").run(now, hash);
        return false;
      }
      this.#recordTransition(id, null, "new", 0, now, "detected");
      return true;
    });
    if (created) this.#onTransition(id);
    return { id, created };
  }

  #row(row) {
    return row === undefined ? undefined : { ...row, detail: JSON.parse(row.detail) };
  }

  get(id) {
    return this.#row(this.#db.prepare("SELECT * FROM findings WHERE id = ?").get(id));
  }

  list(...statuses) {
    const where = statuses.length > 0 ? `WHERE status IN (${statuses.map(() => "?").join(", ")})` : "";
    return this.#db
      .prepare(`SELECT * FROM findings ${where} ORDER BY detected_at, id`)
      .all(...statuses)
      .map((row) => this.#row(row));
  }

  /**
   * Moves a finding to `to`, applying `patch` in the same commit. It applies only if the stored
   * status and attempt still match `finding`, so a stale caller can't overwrite newer progress.
   */
  transition(finding, to, { patch = {}, note } = {}) {
    if (!ALLOWED[finding.status]?.includes(to)) {
      throw new Error(`${finding.id}: ${finding.status} -> ${to} is not an allowed transition`);
    }
    const now = this.#clock();
    const { sets, values } = this.#patchSql(patch);
    this.#transaction(() => {
      const { changes } = this.#db
        .prepare(`UPDATE findings SET ${[...sets, "status = ?", "updated_at = ?"].join(", ")} WHERE id = ? AND status = ? AND attempt = ?`)
        .run(...values, to, now, finding.id, finding.status, finding.attempt);
      if (Number(changes) !== 1) throw new Error(`${finding.id} changed while it was being processed`);
      this.#recordTransition(finding.id, finding.status, to, patch.attempt ?? finding.attempt, now, note);
    });
    this.#onTransition(finding.id);
    return this.get(finding.id);
  }

  /** Saves progress that isn't a status change, such as the attempt's base commit or the PR number. */
  update(id, patch) {
    const { sets, values } = this.#patchSql(patch);
    this.#db.prepare(`UPDATE findings SET ${[...sets, "updated_at = ?"].join(", ")} WHERE id = ?`).run(...values, this.#clock(), id);
    return this.get(id);
  }

  #patchSql(patch) {
    const keys = Object.keys(patch);
    const unknown = keys.find((key) => !PATCHABLE.includes(key));
    if (unknown !== undefined) throw new Error(`findings.${unknown} can't be patched`);
    return { sets: keys.map((key) => `${key} = ?`), values: keys.map((key) => patch[key]) };
  }

  /** Records what the Gatekeeper is polling. The first poll of an attempt keeps its started_at. */
  savePoll(finding, result) {
    const now = this.#clock();
    this.#db
      .prepare(
        `INSERT INTO gate_polls (finding_id, attempt, branch, head_sha, started_at, last_polled_at, last_result)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (finding_id, attempt) DO UPDATE SET last_polled_at = excluded.last_polled_at, last_result = excluded.last_result`
      )
      .run(finding.id, finding.attempt, finding.branch, finding.head_sha, now, now, result);
  }

  getPoll(finding) {
    return this.#db.prepare("SELECT * FROM gate_polls WHERE finding_id = ? AND attempt = ?").get(finding.id, finding.attempt);
  }

  transitions(id) {
    return this.#db.prepare("SELECT * FROM transitions WHERE finding_id = ? ORDER BY seq").all(id);
  }

  lastTransitionAt() {
    return this.#db.prepare("SELECT at FROM transitions ORDER BY seq DESC LIMIT 1").get()?.at;
  }

  getScanState(key) {
    const row = this.#db.prepare("SELECT value FROM scan_state WHERE key = ?").get(key);
    return row === undefined ? undefined : JSON.parse(row.value);
  }

  setScanState(key, value) {
    this.#db
      .prepare("INSERT INTO scan_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .run(key, JSON.stringify(value));
  }

  startScan() {
    this.setScanState("scan_draft", { errors: [] });
  }

  /** Keeps a scan's new baseline or an error until finishScan. A repeated step doesn't add its error twice. */
  stageScan({ baseline, error }) {
    const draft = this.getScanState("scan_draft");
    if (baseline !== undefined) draft.baseline = baseline;
    if (error !== undefined && !draft.errors.includes(error)) draft.errors.push(error);
    this.setScanState("scan_draft", draft);
  }

  /**
   * The Scanner's last step: the baseline (when there is a new one) and last-run record commit together.
   * Returns the scan's errors. Repeating it after a crash changes nothing.
   */
  finishScan() {
    const draft = this.getScanState("scan_draft");
    if (draft === undefined) return this.getScanState("last_run").errors;
    this.#transaction(() => {
      if (draft.baseline !== undefined) this.setScanState("port_baseline", draft.baseline);
      this.setScanState("last_run", { at: this.#clock(), errors: draft.errors });
      this.#db.prepare("DELETE FROM scan_state WHERE key = 'scan_draft'").run();
    });
    return draft.errors;
  }
}

/**
 * Takes the crew lock by holding a SQLite write lock. The operating system drops it when the process
 * dies, so a killed crew never leaves a stale lock behind.
 */
export function acquireCrewLock(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, "crew.lock"));
  try {
    db.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    db.close();
    if (/locked|busy/i.test(error.message)) throw new Error("Another night shift process is already running.");
    throw error;
  }
  return () => db.close();
}
