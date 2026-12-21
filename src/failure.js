// Turns what a failed fix printed into one short reason for the reports. The raw output is stored next to it.

const MAX_REASON = 200;
const MAX_COMMAND = 100;
const MAX_OUTPUT = 50_000;

/** Reasons that the night summary recognises. NO_CHANGES is only found in stores from before reasons were short. */
export const EDITS_BLOCKED = "Tirion wasn't allowed to edit files";
export const NO_CHANGES = "Tirion finished without changing any files";
export const SETUP_FAILED = "setup failed";

export function shorten(text, max = MAX_REASON) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
}

/** Everything a command printed, or the end of it if that is a lot. */
export const rawOutput = ({ stdout, stderr }) => [stderr, stdout].map((text) => text.trim()).filter(Boolean).join("\n").slice(-MAX_OUTPUT);

export const timedOutReason = (seconds) => `timed out after ${Number((seconds / 60).toFixed(1))} min`;

/** The shell command that Tirion was refused network access for, if there was one. */
export function deniedNetworkCommand(output) {
  for (const line of output.split("\n")) {
    const end = line.indexOf(", denied: ");
    if (line.startsWith("tool: shell, ") && end > 0 && line.slice(end).includes("network")) return line.slice("tool: shell, ".length, end);
  }
  return undefined;
}

/** The check that still failed when Tirion stopped early, as in "The check `shell: npm test` still fails". */
export function unfinishedCheck(output) {
  const opening = "The check `";
  const start = output.lastIndexOf(opening);
  const end = output.indexOf("` still fails", start);
  if (start === -1 || end === -1) return undefined;
  return output.slice(start + opening.length, end).replace("shell: ", "").trim();
}

/** Whether a check only runs tests. The Fixer can repeat those itself, but not a type check or a build. */
export const isTestCheck = (command) => /\btests?\b/i.test(command) && !/typecheck|tsc|lint|build/i.test(command);

/** Why a Tirion run that exited with an error failed. */
export function exitReason(code, output) {
  const error = output.split("\n").findLast((line) => line.startsWith("error: "));
  if (error !== undefined) return shorten(`Tirion stopped: ${error.slice("error: ".length)}`);
  const denied = deniedNetworkCommand(output);
  if (denied !== undefined) return `network denied: ${shorten(denied, MAX_COMMAND)}`;
  const check = unfinishedCheck(output);
  if (check !== undefined) return `check failed: ${shorten(check, MAX_COMMAND)}`;
  const last = output.split("\n").findLast((line) => line.trim() !== "");
  return shorten(`Tirion exited with code ${code}${last === undefined ? "" : `: ${last}`}`);
}

/** The first line of an answer that says something, without its Markdown marks. */
function firstLine(answer) {
  const lines = answer.split("\n").map((line) => line.replaceAll("*", "").replaceAll("`", "").replace(/^[#>\-\s]+/, "").trim());
  return lines.find(Boolean);
}

/** Why a fix that changed nothing failed, in Tirion's own words where it gave any. */
export function noChangesReason({ answer = "", editsBlocked = false, output = "" } = {}) {
  if (editsBlocked) return EDITS_BLOCKED;
  const denied = deniedNetworkCommand(output);
  if (denied !== undefined) return `network denied: ${shorten(denied, MAX_COMMAND)}`;
  const said = firstLine(answer);
  return said === undefined ? "no change made" : shorten(`no change made: ${said}`);
}

/** The short reason for a note from before they were short, which held the raw output. */
export function reasonFromOldNote(note) {
  if (note.startsWith("Tirion timed out")) return "timed out";
  if (note.startsWith("TEST_SETUP_COMMAND")) return SETUP_FAILED;
  if (note.startsWith(EDITS_BLOCKED)) return EDITS_BLOCKED;
  const said = `${NO_CHANGES}. It said: `;
  if (note.startsWith(said)) return noChangesReason({ answer: note.slice(said.length) });
  const exited = /^Tirion exited with code (\d+): /.exec(note);
  return exited === null ? note : exitReason(exited[1], note.slice(exited[0].length));
}
