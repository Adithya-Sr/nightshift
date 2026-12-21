import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { SqliteMemoryStore } from "@future-agi/omega-core";
import { failedConditions } from "./morning.js";

// What the crew learns from fixes that didn't work, kept in Omega's memory store so that later Tirion runs on the same
// kind of problem can avoid the same mistake. A lesson's scopes are tags: rule:<sonar rule key>, type:<finding type>
// and repo:<owner/name>. Omega's own scope is `workspace`, with the repository as the workspace, so one store never
// mixes repositories.

const MAX_LESSON = 300;
const MAX_RECALLED = 5;
const NOTE = "lesson";

/** Lessons as plain text that can't break out of a prompt's data block, or carry Markdown into a report. */
export function sanitize(text) {
  return String(text)
    .replaceAll(/[\u0000-\u001f\u007f]+/g, " ")
    .replaceAll(/-{3,}/g, "-")
    .replaceAll("`", "'")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LESSON);
}

/** The lines of a failed gate's report that name open issues, as "rule at place: message". */
function openIssues(detail) {
  const lines = detail.split("\n").map((text) => text.trim());
  const start = lines.indexOf("Open issues on the PR:");
  return start === -1 ? [] : lines.slice(start + 1).filter(Boolean);
}

/** What a failed quality gate teaches, in one or two sentences. */
export function gateLesson(detail) {
  const issues = openIssues(detail);
  const rules = [...new Set(issues.map((issue) => issue.split(" ")[0]))].slice(0, 3);
  const introduced = issues.length === 0 ? "" : ` The fix brought ${issues.length} new issue(s), of the rules ${rules.join(", ")}.`;
  return `A fix of this kind failed the SonarQube Cloud quality gate. Failed conditions: ${failedConditions(detail)}.${introduced}`;
}

export const fixFailedLesson = (reason) => `A fix of this kind failed: ${reason}.`;
export const closedLesson = (number) => `PR #${number} with a fix of this kind was closed without being merged.`;
export const rejectedLesson = (why) => `A reviewer rejected a fix of this kind: ${why}.`;

/** The lessons a status change says a Tirion run used, as [{ id, text }]. */
export const lessonsUsed = ({ lessons }) => (lessons ? JSON.parse(lessons) : []);

/** For agents and commands that run without a memory store. */
export const NO_LESSONS = {
  record: async () => undefined,
  recall: async () => [],
  since: async () => [],
  close() {}
};

export class Lessons {
  #store;
  #repository;
  #now;
  #log;

  constructor(store, { repository, now = () => new Date(), log = () => {} }) {
    this.#store = store;
    this.#repository = repository || "local";
    this.#now = now;
    this.#log = log;
  }

  /** Opens the store in `file`, which survives restarts. */
  static async open(file, options = {}) {
    mkdirSync(dirname(file), { recursive: true });
    return new Lessons(await SqliteMemoryStore.open(file), options);
  }

  close() {
    this.#store.close();
  }

  get #identity() {
    return { workspaceId: this.#repository };
  }

  /** The scopes of a finding's lessons. Only Sonar's findings have a rule. */
  scopes({ type, detail }) {
    return [...(detail?.rule ? [`rule:${detail.rule}`] : []), `type:${type}`, `repo:${this.#repository}`];
  }

  async #all() {
    return this.#store.list("workspace", { identity: this.#identity });
  }

  /**
   * Stores what `finding` teaches. `key` names the event, so that an agent step repeated after a crash doesn't store
   * it twice. Returns the lesson, or undefined if it's known already or can't be stored: the crew works without it.
   */
  async record(finding, { key, event, text }) {
    try {
      if ((await this.#all()).some(({ metadata }) => metadata?.key === key)) return undefined;
      const record = await this.#store.put({
        kind: "episodic",
        scope: "workspace",
        workspaceId: this.#repository,
        content: sanitize(text),
        tags: [NOTE, ...this.scopes(finding)],
        importance: 0.5,
        metadata: { key, event, findingId: finding.id, rule: finding.detail?.rule ?? null, type: finding.type, recordedAt: this.#now().toISOString() }
      });
      return { id: record.id, text: record.content, scopes: record.tags.filter((tag) => tag !== NOTE) };
    } catch (error) {
      // Omega's write gate refuses text that looks like a secret.
      this.#log(`memory: couldn't store a lesson from ${finding.id}: ${error.message}`);
      return undefined;
    }
  }

  /**
   * Up to 5 lessons for a finding's rule, or for its type when it has no rule, in its repository. A lesson of another
   * rule is never recalled, even for the same type.
   */
  async recall(finding) {
    const scopes = this.scopes(finding);
    try {
      const hits = await this.#store.search({
        // Omega ranks by matching words, and drops a record that matches none. The scopes are words every lesson of
        // this kind carries as tags.
        text: sanitize(`${scopes.join(" ")} ${finding.detail?.message ?? finding.detail?.title ?? finding.detail?.name ?? ""}`),
        scopes: ["workspace"],
        workspaceId: this.#repository,
        tags: [scopes[0]],
        retrieval: { mode: "hybrid" },
        limit: MAX_RECALLED * 4
      });
      return hits
        .filter(({ record }) => scopes.every((scope) => record.tags.includes(scope)))
        .slice(0, MAX_RECALLED)
        .map(({ record }) => ({ id: record.id, text: sanitize(record.content) }));
    } catch (error) {
      this.#log(`memory: couldn't recall lessons for ${finding.id}: ${error.message}`);
      return [];
    }
  }

  /** The lessons recorded since `iso`, oldest first, with what they're about. */
  async since(iso) {
    const records = await this.#all();
    return records
      .filter(({ metadata }) => typeof metadata?.recordedAt === "string" && metadata.recordedAt >= iso)
      .sort((a, b) => (a.metadata.recordedAt < b.metadata.recordedAt ? -1 : 1))
      .map(({ id, content, metadata }) => ({ id, text: sanitize(content), rule: metadata.rule, type: metadata.type, event: metadata.event, findingId: metadata.findingId }));
  }
}

/** The same lessons, with every recall and new lesson also given to `trace` as an Omega trace event of that kind. */
export function tracedLessons(lessons, trace) {
  return {
    since: (iso) => lessons.since(iso),
    close: () => lessons.close(),
    async record(finding, lesson) {
      const recorded = await lessons.record(finding, lesson);
      if (recorded !== undefined) await trace("memory.written", { findingId: finding.id, event: lesson.event, lessons: [recorded.id], scopes: recorded.scopes });
      return recorded;
    },
    async recall(finding) {
      const recalled = await lessons.recall(finding);
      const scopes = lessons.scopes?.(finding) ?? [];
      await trace("memory.recalled", { findingId: finding.id, scopes, recalled: recalled.length, lessons: recalled.map(({ id }) => id) });
      return recalled;
    }
  };
}
