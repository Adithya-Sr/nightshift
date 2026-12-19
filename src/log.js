import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function consoleLog(message) {
  console.log(`${new Date().toISOString()} ${message}`);
}

const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/**
 * Writes runs/<finding-id>.log from the stored transitions. Each write rebuilds the whole file and
 * renames it into place, so a kill can't leave half a line, and a restart restores missing ones.
 */
export function writeLifecycleLog(runsDir, store, id) {
  mkdirSync(runsDir, { recursive: true });
  const lines = store.transitions(id).map(({ at, from_status: from, to_status: to, attempt, note }) => {
    const change = from === null ? to : `${from} -> ${to}`;
    return `${at} ${id} ${change} attempt=${attempt}${note ? ` | ${oneLine(note)}` : ""}\n`;
  });
  replaceFile(join(runsDir, `${id}.log`), lines.join(""));
}

/** Writes a whole file and renames it into place, so nobody ever sees half of it. */
export function replaceFile(file, contents) {
  writeFileSync(`${file}.tmp`, contents);
  renameSync(`${file}.tmp`, file);
}

export function rebuildLifecycleLogs(runsDir, store) {
  for (const { id } of store.list()) writeLifecycleLog(runsDir, store, id);
}
