import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { reasonFromOldNote } from "./failure.js";

// Every status change the crew may make. Anything else is a bug and throws.
const ALLOWED = {
  new: ["in_progress", "needs_human", "dropped"],
  retry: ["in_progress", "needs_human", "dropped"],
  in_progress: ["pending_gate", "failed", "needs_human"], // needs_human: no test could reproduce the problem
  pending_gate: ["done", "retry", "needs_human", "awaiting_approval", "dropped"],
  awaiting_approval: ["done", "needs_human", "retry"],
  failed: ["retry", "dropped"],
  needs_human: ["retry", "pending_gate", "dropped"],
  done: [],
  dropped: ["new"] // Only for bugs in a pull request: it was closed, or they are gone from it.
};

const PATCHABLE = ["risk", "attempt", "branch", "base_sha", "head_sha", "pr_number", "proof"];
const JSON_COLUMNS = new Set(["proof"]);
const BRANCH_PATCHABLE = ["head_sha", "failed_gates", "failure_context"];

const FINDINGS_COLUMNS = `(
  id TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('cve', 'flaky_test', 'attack_surface', 'hotspot', 'code_bug')),
  detected_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  detail TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN
    ('new', 'in_progress', 'pending_gate', 'retry', 'failed', 'done', 'needs_human', 'awaiting_approval', 'dropped')),
  source_pr INTEGER, -- the pull request the bug is in; NULL when it's in the base branch
  risk TEXT CHECK (risk IN ('low', 'high')), -- NULL until triage
  attempt INTEGER NOT NULL DEFAULT 0,
  failed_gates INTEGER NOT NULL DEFAULT 0, -- this and the next are only read from older stores, see fix_branches
  failure_context TEXT,
  branch TEXT,
  base_sha TEXT,
  head_sha TEXT,
  pr_number INTEGER,
  proof TEXT, -- JSON, see proof.js; NULL when the fix needs none or hasn't been checked
  updated_at TEXT NOT NULL
)`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS findings ${FINDINGS_COLUMNS};
CREATE TABLE IF NOT EXISTS fix_branches ( -- one per fix pull request, shared by all the findings it fixes
  branch TEXT PRIMARY KEY,
  source_pr INTEGER,
  base TEXT, -- where it merges into; NULL for the base branch
  head_sha TEXT,
  pr_number INTEGER,
  pr_url TEXT,
  described INTEGER NOT NULL DEFAULT 0, -- how many findings the pull request's description lists
  failed_gates INTEGER NOT NULL DEFAULT 0,
  failure_context TEXT, -- set while the branch has a failed gate to correct
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_prs ( -- the pull requests the crew checked
  number INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  url TEXT,
  head_ref TEXT NOT NULL,
  open INTEGER NOT NULL,
  checked_at TEXT NOT NULL,
  report TEXT NOT NULL -- JSON, what reports/pr-<number>.md shows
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
  note TEXT,
  output TEXT, -- what a failed fix printed; the note is the short reason
  lessons TEXT -- JSON, the lessons from Omega's memory that the Tirion run before this change used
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
CREATE TABLE IF NOT EXISTS tirion_runs ( -- every Tirion run, with what Tirion said it cost; NULL when it didn't say
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('fix', 'code_review', 'pr_review')),
  finding_id TEXT, -- a fix's finding
  attempt INTEGER, -- and its attempt
  pr_number INTEGER, -- a pull request review's pull request
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('finished', 'failed')),
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_usd REAL
);
`; // scan_state holds port_baseline, last_run, scan_draft, schedule, pr_reports_since, check_<step>, night:<night>, open_night, latest_night and lessons_given:<finding>:<attempt>, each as JSON.

/**
 * Orders by UTF-16 code units, as sort() does by default. Not localeCompare: a different order would change the
 * content hash, and with it the id, of every stored finding.
 */
const byCodeUnit = (a, b) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

/** JSON with sorted keys, so equal content always hashes the same. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort(byCodeUnit).map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function contentHash(type, identity) {
  return createHash("sha256").update(`${type}\n${canonical(identity)}`).digest("hex");
}

export class FindingsStore {
  #db;
  #clock;
  #listeners;

  constructor(path, { clock = () => new Date().toISOString(), onTransition = () => {} } = {}) {
    mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#clock = clock;
    this.#listeners = [onTransition];
    // FULL makes each commit reach the disk before the call returns.
    this.#db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
    this.#db.exec(SCHEMA);
    this.#upgradeFindings();
    this.#upgradeTransitions();
    // Stores from before pull request descriptions were compared lack it. tirion_runs is created above if missing.
    const branchColumns = this.#db.prepare("SELECT name FROM pragma_table_info('fix_branches')").all().map(({ name }) => name);
    if (!branchColumns.includes("body_hash")) this.#db.exec("ALTER TABLE fix_branches ADD COLUMN body_hash TEXT");
  }

  /** Stores one Tirion run. Unknown usage is null, never a guess. */
  saveTirionRun({ kind, findingId, attempt, prNumber, startedAt, endedAt, outcome, model, inputTokens, outputTokens, costUsd }) {
    this.#db
      .prepare(
        `INSERT INTO tirion_runs (kind, finding_id, attempt, pr_number, started_at, ended_at, outcome, model, input_tokens, output_tokens, cost_usd)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(kind, findingId ?? null, attempt ?? null, prNumber ?? null, startedAt, endedAt, outcome, model ?? null, inputTokens ?? null, outputTokens ?? null, costUsd ?? null);
  }

  /** Every stored Tirion run, oldest first. */
  tirionRuns() {
    return this.#db.prepare("SELECT * FROM tirion_runs ORDER BY seq").all();
  }

  /** Failed fixes used to keep Tirion's raw output as their note. It moves to its own column, for the logs only. */
  #upgradeTransitions() {
    this.#transaction(() => {
      const columns = this.#db.prepare("SELECT name FROM pragma_table_info('transitions')").all().map(({ name }) => name);
      if (!columns.includes("lessons")) this.#db.exec("ALTER TABLE transitions ADD COLUMN lessons TEXT");
      if (columns.includes("output")) return;
      this.#db.exec("ALTER TABLE transitions ADD COLUMN output TEXT");
      const update = this.#db.prepare("UPDATE transitions SET note = ?, output = ? WHERE seq = ?");
      for (const { seq, note } of this.#db.prepare("SELECT seq, note FROM transitions WHERE to_status = 'failed' AND note IS NOT NULL").all()) {
        const reason = reasonFromOldNote(note);
        if (reason !== note) update.run(reason, note, seq);
      }
    });
  }

  /**
   * Stores from earlier versions lack newer columns, finding types or statuses. SQLite can't change a CHECK,
   * so the table is rebuilt the way its documentation describes, with foreign keys off until it's back in place.
   */
  #upgradeFindings() {
    this.#db.exec("PRAGMA foreign_keys = OFF");
    this.#transaction(() => {
      const columns = this.#db.prepare("SELECT name FROM pragma_table_info('findings')").all().map(({ name }) => name);
      const { sql } = this.#db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'findings'").get();
      const isCurrent = ["'code_bug'", "'awaiting_approval'"].every((value) => sql.includes(value));
      if (["risk", "source_pr", "proof"].every((name) => columns.includes(name)) && isCurrent) return;
      const names = columns.join(", ");
      this.#db.exec(`
        CREATE TABLE findings_upgraded ${FINDINGS_COLUMNS};
        INSERT INTO findings_upgraded (${names}) SELECT ${names} FROM findings;
        DROP TABLE findings;
        ALTER TABLE findings_upgraded RENAME TO findings;
      `);
      if (columns.includes("source_pr")) return;
      // Each finding used to have its own branch. Pushed ones keep it and settle there, the others join a shared one.
      this.#db
        .prepare("UPDATE findings SET branch = NULL, base_sha = NULL, head_sha = NULL WHERE status = 'failed' OR (status IN ('new', 'retry') AND failure_context IS NULL)")
        .run();
      this.#db
        .prepare(
          `INSERT OR IGNORE INTO fix_branches (branch, head_sha, pr_number, described, failed_gates, failure_context, created_at)
           SELECT branch, head_sha, pr_number, 1, failed_gates, CASE status WHEN 'pending_gate' THEN NULL ELSE failure_context END, updated_at
           FROM findings WHERE branch IS NOT NULL`
        )
        .run();
    });
    this.#db.exec("PRAGMA foreign_keys = ON");
  }

  close() {
    this.#db.close();
  }

  /** Calls `listener` with a finding's id after each of its status changes is stored. */
  subscribe(listener) {
    this.#listeners.push(listener);
  }

  #notify(id) {
    for (const listener of this.#listeners) listener(id);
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

  #recordTransition({ id, from, to, attempt, at, note, output, lessons }) {
    this.#db
      .prepare("INSERT INTO transitions (finding_id, from_status, to_status, attempt, at, note, output, lessons) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, from, to, attempt, at, note ?? null, output ?? null, lessons?.length > 0 ? JSON.stringify(lessons) : null);
  }

  /**
   * Adds a finding unless one with the same content hash exists, whatever its status.
   * `identity` holds only the stable facts: anything that varies between runs belongs in `detail`.
   */
  addFinding(finding) {
    const result = this.#transaction(() => this.#insertFinding(finding, this.#clock()));
    if (result.created) this.#notify(result.id);
    return result;
  }

  #insertFinding({ type, identity, detail, sourcePr = null }, now) {
    const hash = contentHash(type, identity);
    const id = `${type.replaceAll("_", "-")}-${hash.slice(0, 12)}`;
    const { changes } = this.#db
      .prepare(
        `INSERT INTO findings (id, content_hash, type, detected_at, last_seen_at, detail, status, source_pr, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?) ON CONFLICT (content_hash) DO NOTHING`
      )
      .run(id, hash, type, now, now, JSON.stringify(detail), sourcePr, now);
    const created = Number(changes) === 1;
    if (created) this.#recordTransition({ id, from: null, to: "new", attempt: 0, at: now, note: "detected" });
    else this.#markSeen(id, now);
    return { id, created };
  }

  #markSeen(id, now) {
    this.#db.prepare("UPDATE findings SET last_seen_at = ? WHERE id = ?").run(now, id);
  }

  /**
   * Records what a finished check of one finding type found, in the base branch or in one pull request. Findings of
   * that type and place that aren't in `docs` are gone.
   */
  saveDocs(type, docs, sourcePr = null) {
    const now = this.#clock();
    this.#transaction(() => {
      this.#db
        .prepare(
          `INSERT INTO finding_docs (finding_id, doc, present, checked_at) SELECT id, NULL, 0, ? FROM findings WHERE type = ? AND source_pr IS ?
           ON CONFLICT (finding_id) DO UPDATE SET present = 0, checked_at = excluded.checked_at`
        )
        .run(now, type, sourcePr);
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
    for (const { id, detail } of this.#db.prepare("SELECT id, detail FROM findings WHERE type = 'code_bug' AND source_pr IS NULL").all()) {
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
    for (const id of created) this.#notify(id);
    return created;
  }

  #row(row) {
    return row === undefined ? undefined : { ...row, detail: JSON.parse(row.detail), proof: row.proof ? JSON.parse(row.proof) : null };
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
  transition(finding, to, options) {
    return this.transitionAll([finding], to, options)[0];
  }

  /**
   * The same for several findings of one fix branch, all in one commit. `branchPatch` updates that branch's row in
   * the same commit, so a finding and its branch can't disagree after a crash. `note` is a short reason for the
   * reports, and `output` is raw output that only the finding's history log shows. `lessons` are the lessons, as
   * [{ id, text }], that the Tirion run which led to this change was given.
   */
  transitionAll(findings, to, { patch = {}, branchPatch, note, output, lessons } = {}) {
    const wrong = findings.find(({ status }) => !ALLOWED[status]?.includes(to));
    if (wrong !== undefined) throw new Error(`${wrong.id}: ${wrong.status} -> ${to} is not an allowed transition`);
    if (findings.length === 0) return [];
    const now = this.#clock();
    const { sets, values } = this.#patchSql(patch);
    this.#transaction(() => {
      for (const finding of findings) {
        const { changes } = this.#db
          .prepare(`UPDATE findings SET ${[...sets, "status = ?", "updated_at = ?"].join(", ")} WHERE id = ? AND status = ? AND attempt = ?`)
          .run(...values, to, now, finding.id, finding.status, finding.attempt);
        if (Number(changes) !== 1) throw new Error(`${finding.id} changed while it was being processed`);
        this.#recordTransition({ id: finding.id, from: finding.status, to, attempt: patch.attempt ?? finding.attempt, at: now, note, output, lessons });
      }
      if (branchPatch !== undefined) {
        const forBranch = this.#patchSql(branchPatch, BRANCH_PATCHABLE);
        this.#db.prepare(`UPDATE fix_branches SET ${forBranch.sets.join(", ")} WHERE branch = ?`).run(...forBranch.values, findings[0].branch);
      }
    });
    for (const { id } of findings) this.#notify(id);
    return findings.map(({ id }) => this.get(id));
  }

  /** Adds a branch for fixes. Its findings are claimed right after, and a branch without any is ignored. */
  addFixBranch({ branch, sourcePr, base }) {
    this.#db.prepare("INSERT OR IGNORE INTO fix_branches (branch, source_pr, base, created_at) VALUES (?, ?, ?, ?)").run(branch, sourcePr, base, this.#clock());
  }

  fixBranch(branch) {
    return this.#db.prepare("SELECT * FROM fix_branches WHERE branch = ?").get(branch);
  }

  /** Every fix branch, oldest first. */
  fixBranches() {
    return this.#db.prepare("SELECT * FROM fix_branches ORDER BY created_at, branch").all();
  }

  /** The findings a fix branch holds, or is about to. */
  members(branch) {
    return this.#db.prepare("SELECT * FROM findings WHERE branch = ? ORDER BY detected_at, id").all(branch).map((row) => this.#row(row));
  }

  /** Saves a branch's pull request, and how many findings its description lists. */
  savePullRequest(branch, { number, url, described, bodyHash }) {
    this.#transaction(() => {
      this.#db
        .prepare("UPDATE fix_branches SET pr_number = ?, pr_url = ?, described = ?, body_hash = ? WHERE branch = ?")
        .run(number, url ?? null, described, bodyHash ?? null, branch);
      this.#db.prepare("UPDATE findings SET pr_number = ? WHERE branch = ?").run(number, branch);
    });
    return this.fixBranch(branch);
  }

  /** Saves a pull request the crew checked. */
  saveSource({ number, title, author, url, headRef, open, checkedAt, report }) {
    this.#db
      .prepare(
        `INSERT INTO source_prs (number, title, author, url, head_ref, open, checked_at, report) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (number) DO UPDATE SET title = excluded.title, author = excluded.author, url = excluded.url,
           head_ref = excluded.head_ref, open = excluded.open, checked_at = excluded.checked_at, report = excluded.report`
      )
      .run(number, title, author, url ?? null, headRef, open ? 1 : 0, checkedAt, JSON.stringify(report));
    return this.source(number);
  }

  closeSource(number) {
    this.#db.prepare("UPDATE source_prs SET open = 0 WHERE number = ?").run(number);
  }

  source(number) {
    const row = this.#db.prepare("SELECT * FROM source_prs WHERE number = ?").get(number);
    return row === undefined ? undefined : { ...row, report: JSON.parse(row.report) };
  }

  sources() {
    return this.#db.prepare("SELECT * FROM source_prs ORDER BY number").all().map((row) => ({ ...row, report: JSON.parse(row.report) }));
  }

  /** Saves progress that isn't a status change, such as the attempt's base commit. */
  update(id, patch) {
    const { sets, values } = this.#patchSql(patch);
    this.#db.prepare(`UPDATE findings SET ${[...sets, "updated_at = ?"].join(", ")} WHERE id = ?`).run(...values, this.#clock(), id);
    return this.get(id);
  }

  #patchSql(patch, allowed = PATCHABLE) {
    const keys = Object.keys(patch);
    const unknown = keys.find((key) => !allowed.includes(key));
    if (unknown !== undefined) throw new Error(`${unknown} can't be patched`);
    const value = (key) => (JSON_COLUMNS.has(key) && patch[key] !== null ? JSON.stringify(patch[key]) : patch[key]);
    return { sets: keys.map((key) => `${key} = ?`), values: keys.map(value) };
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

  deleteScanState(key) {
    this.#db.prepare("DELETE FROM scan_state WHERE key = ?").run(key);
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
