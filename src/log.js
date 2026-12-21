import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function consoleLog(message) {
  console.log(`${new Date().toISOString()} ${message}`);
}

const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/** One status change, with the lessons from Omega's memory that the Tirion run before it was given. */
export function transitionText(id, { from_status: from, to_status: to, attempt, note, lessons }) {
  const change = from === null ? to : `${from} -> ${to}`;
  const used = lessons ? ` | used lessons: ${JSON.parse(lessons).map(({ id: lesson }) => lesson).join(", ")}` : "";
  return `${id} ${change} attempt=${attempt}${note ? ` | ${oneLine(note)}` : ""}${used}`;
}

const transitionLine = (id, transition) => `${transition.at} ${transitionText(id, transition)}`;

const indented = (text) => text.split(/\r?\n/).map((line) => `    ${line}`.trimEnd()).join("\n");

function writeTransitions(dir, id, transitions, { withOutput = false } = {}) {
  mkdirSync(dir, { recursive: true });
  const lines = transitions.map((transition) => {
    const { output } = transition;
    const raw = withOutput && output ? `${indented(output)}\n` : "";
    return `${transitionLine(id, transition)}\n${raw}`;
  });
  replaceFile(join(dir, `${id}.log`), lines.join(""));
}

/**
 * Writes runs/history/<finding-id>.log, a finding's whole life across all nights, from the stored transitions.
 * What a failed fix printed follows its line, indented. No other log or report shows it.
 * Each write rebuilds the whole file and renames it into place, so a kill can't leave half a line, and a
 * restart restores missing ones.
 */
export function writeLifecycleLog(runsDir, store, id) {
  writeTransitions(join(runsDir, "history"), id, store.transitions(id), { withOutput: true });
}

/** Writes one log per finding in `transitions`, which are those of a single night. */
export function writeNightFindingLogs(dir, transitions) {
  mkdirSync(dir, { recursive: true });
  for (const [id, own] of Map.groupBy(transitions, ({ finding_id: findingId }) => findingId)) writeTransitions(dir, id, own);
}

/** Writes a whole file and renames it into place, so nobody ever sees half of it. */
export function replaceFile(file, contents) {
  writeFileSync(`${file}.tmp`, contents);
  renameSync(`${file}.tmp`, file);
}

export function rebuildLifecycleLogs(runsDir, store) {
  for (const { id } of store.list()) {
    writeLifecycleLog(runsDir, store, id);
    // Earlier versions kept these logs directly in runs/. The one just written holds the same lines.
    rmSync(join(runsDir, `${id}.log`), { force: true });
  }
}
