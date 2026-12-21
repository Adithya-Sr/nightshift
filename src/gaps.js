import { count } from "./markdown.js";
import { lengthOf, timeOfDay } from "./time.js";

// A gap is a period of a night when the crew did nothing, as { from, to, restarted, inProgress, repeated }. `restarted`
// tells a killed process from a sleeping computer. `inProgress` are the findings that were being fixed, and `repeated`
// those whose attempt had to start again.

/** The crew shows a sign of life every minute, so a longer silence than this means it wasn't at work. */
export const SILENCE_MS = 15 * 60_000;

export const isSilence = (gap) => lengthOf(gap) > SILENCE_MS;

export function silenceText({ from, to, restarted }) {
  const why = restarted ? "the process wasn't running" : "the computer was asleep or the process was suspended";
  return `no activity from ${timeOfDay(from)} to ${timeOfDay(to)}: ${why}`;
}

/** One line on a gap for the night's report. `unsettled` counts its findings that nobody has picked up again yet. */
export function interruptionText(gap) {
  const { from, to, restarted, repeated = [], unsettled = 0 } = gap;
  if (!restarted) return silenceText(gap);
  return [
    `interrupted at ${timeOfDay(from)}`,
    `Omega resumed at ${timeOfDay(to)}`,
    `${count(repeated.length, "attempt")} repeated`,
    unsettled === 0 ? "nothing lost" : `${count(unsettled, "finding")} still to resume`
  ].join(", ");
}
