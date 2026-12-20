import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Every status change the crew may make. Anything else is a bug and throws.
const ALLOWED = {
  new: ["in_progress", "needs_human"],
  retry: ["in_progress", "needs_human"],
  in_progress: ["pending_gate", "failed"],
  pending_gate: ["done", "retry", "needs_human"],
  failed: ["retry"],
  needs_human: ["retry", "pending_gate"],
  done: []
};

const PATCHABLE = ["risk", "attempt", "failed_gates", "failure_context", "branch", "base_sha", "head_sha", "pr_number"];

const FINDINGS_COLUMNS = `(
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('cve', 'flaky_test', 'attack_surface', 'hotspot', 'code_bug')),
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
)`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS findings ${FINDINGS_COLUMNS};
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
CREATE TABLE IF NOT EXISTS finding_docs (
  finding_id TEXT PRIMARY KEY REFERENCES findings(id),
  doc TEXT, -- JSON, what the report shows; NULL if the source stopped reporting it before this table existed
  present INTEGER NOT NULL, -- whether the source's latest finished check still found it
  checked_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS file_reviews (
  path TEXT PRIMARY KEY,
  blob TEXT NOT NULL,
  reviewed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pr_reviews (
  pr_number INTEGER PRIMARY KEY,
  head_sha TEXT NOT NULL,
  review TEXT NOT NULL, -- JSON
  reviewed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scan_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`; // scan_state holds port_baseline, last_run, scan_draft, schedule, pr_reports_since, check_<step>, night:<night> and open_night, each as JSON.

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
    this.#upgradeFindings();
  }

  /**
   * Stores from earlier versions lack the risk column or the newer finding types. SQLite can't change a CHECK,
   * so the table is rebuilt the way its documentation describes, with foreign keys off until it's back in place.
   */
  #upgradeFindings() {
    this.#db.exec("PRAGMA foreign_keys = OFF");
    this.#transaction(() => {
      const columns = this.#db.prepare("SELECT name FROM pragma_table_info('findings')").all().map(({ name }) => name);
      const { sql } = this.#db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'findings'").get();
      if (columns.includes("risk") && sql.includes("'code_bug'")) return;
      const names = columns.join(", ");
      this.#db.exec(`
        CREATE TABLE findings_upgraded ${FINDINGS_COLUMNS};
        INSERT INTO findings_upgraded (${names}) SELECT ${names} FROM findings;
        DROP TABLE findings;
        ALTER TABLE findings_upgraded RENAME TO findings;
      `);
    });
    this.#db.exec("PRAGMA foreign_keys = ON");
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
  addFinding(finding) {
    const result = this.#transaction(() => this.#insertFinding(finding, this.#clock()));
    if (result.created) this.#onTransition(result.id);
    return result;
  }

  #insertFinding({ type, identity, detail }, now) {
    const hash = contentHash(type, identity);
    const id = `${type.replaceAll("_", "-")}-${hash.slice(0, 12)}`;
    const { changes } = this.#db
      .prepare(
        `INSERT INTO findings (id, content_hash, type, detected_at, last_seen_at, detail, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'new', ?) ON CONFLICT (content_hash) DO NOTHING`
      )
      .run(id, hash, type, now, now, JSON.stringify(detail), now);
    const created = Number(changes) === 1;
    if (created) this.#recordTransition(id, null, "new", 0, now, "detected");
    else this.#markSeen(id, now);
    return { id, created };
  }

  #markSeen(id, now) {
    this.#db.prepare("UPDATE findings SET last_seen_at = ? WHERE id = ?").run(now, id);
  }

  /** Records what a finished check of one finding type found. Findings of that type that aren't in `docs` are gone. */
  saveDocs(type, docs) {
    const now = this.#clock();
    this.#transaction(() => {
      this.#db
        .prepare(
          `INSERT INTO finding_docs (finding_id, doc, present, checked_at) SELECT id, NULL, 0, ? FROM findings WHERE type = ?
           ON CONFLICT (finding_id) DO UPDATE SET present = 0, checked_at = excluded.checked_at`
        )
        .run(now, type);
      for (const { id, doc } of docs) this.#saveDoc(id, doc, now);
    });
  }

  #saveDoc(id, doc, now) {
    this.#db
      .prepare(
        `INSERT INTO finding_docs (finding_id, doc, present, checked_at) VALUES (?, ?, 1, ?)
         ON CONFLICT (finding_id) DO UPDATE SET doc = excluded.doc, present = 1, checked_at = excluded.checked_at`
      )
      .run(id, JSON.stringify(doc), now);
  }

  /** Every finding with its saved `doc`, `present` and `checked_at`. They're null if no check has saved them. */
  listWithDocs() {
    return this.#db
      .prepare("SELECT f.*, d.doc, d.present, d.checked_at FROM findings f LEFT JOIN finding_docs d ON d.finding_id = f.id ORDER BY f.detected_at, f.id")
      .all()
      .map((row) => ({ ...this.#row(row), doc: row.doc === null ? undefined : JSON.parse(row.doc) }));
  }

  /** The content each file had when it was last reviewed, by path. */
  reviewedFiles() {
    return new Map(this.#db.prepare("SELECT path, blob FROM file_reviews").all().map(({ path, blob }) => [path, blob]));
  }

  /** Drops files that no longer exist, along with the bugs that were in them. */
  forgetFiles(paths) {
    if (paths.length === 0) return;
    this.#transaction(() => {
      this.#markBugsGone(paths, this.#clock());
      const remove = this.#db.prepare("DELETE FROM file_reviews WHERE path = ?");
      for (const path of paths) remove.run(path);
    });
  }

  #markBugsGone(paths, now) {
    const inFiles = new Set(paths);
    const update = this.#db.prepare("UPDATE finding_docs SET present = 0, checked_at = ? WHERE finding_id = ?");
    for (const { id, detail } of this.#db.prepare("SELECT id, detail FROM findings WHERE type = 'code_bug'").all()) {
      if (inFiles.has(JSON.parse(detail).file)) update.run(now, id);
    }
  }

  /**
   * Saves one review of `files` ({ path, blob }) and every bug it found in them, all in one commit. A bug with a
   * `knownId` is a finding that exists already. Returns the ids of the new findings.
   */
  saveCodeReview(files, bugs) {
    const now = this.#clock();
    const created = this.#transaction(() => {
      this.#markBugsGone(files.map(({ path }) => path), now);
      const ids = [];
      for (const { knownId, detail, doc } of bugs) {
        let id = knownId;
        if (id !== undefined) {
          this.#markSeen(id, now);
        } else {
          const result = this.#insertFinding({ type: "code_bug", identity: { file: detail.file, title: detail.title }, detail }, now);
          id = result.id;
          if (result.created) ids.push(id);
        }
        this.#saveDoc(id, doc, now);
      }
      const review = this.#db.prepare(
        `INSERT INTO file_reviews (path, blob, reviewed_at) VALUES (?, ?, ?)
         ON CONFLICT (path) DO UPDATE SET blob = excluded.blob, reviewed_at = excluded.reviewed_at`
      );
      for (const { path, blob } of files) review.run(path, blob, now);
      return ids;
    });
    for (const id of created) this.#onTransition(id);
    return created;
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

  /** Tirion's saved review of a PR, if it was for this commit. */
  getReview(prNumber, headSha) {
    const row = this.#db.prepare("SELECT review FROM pr_reviews WHERE pr_number = ? AND head_sha = ?").get(prNumber, headSha);
    return row === undefined ? undefined : JSON.parse(row.review);
  }

  saveReview(prNumber, headSha, review) {
    this.#db
      .prepare(
        `INSERT INTO pr_reviews (pr_number, head_sha, review, reviewed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (pr_number) DO UPDATE SET head_sha = excluded.head_sha, review = excluded.review, reviewed_at = excluded.reviewed_at`
      )
      .run(prNumber, headSha, JSON.stringify(review), this.#clock());
  }

  transitions(id) {
    return this.#db.prepare("SELECT * FROM transitions WHERE finding_id = ? ORDER BY seq").all(id);
  }

  lastTransitionSeq() {
    return this.#db.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM transitions").get().seq;
  }

  transitionsAfter(seq) {
    return this.#db.prepare("SELECT * FROM transitions WHERE seq > ? ORDER BY seq").all(seq);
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
