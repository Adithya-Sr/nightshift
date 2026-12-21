/** "1 h 8 min": the two largest units. */
export function duration(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = Math.round(ms / 1000);
  const parts = [[Math.floor(seconds / 3600), "h"], [Math.floor(seconds / 60) % 60, "min"], [seconds % 60, "s"]];
  return parts.filter(([value]) => value > 0).slice(0, 2).map(([value, unit]) => `${value} ${unit}`).join(" ");
}

/** "21:25", in UTC like every other time the crew writes. */
export const timeOfDay = (iso) => new Date(iso).toISOString().slice(11, 16);

/** How long a period with a `from` and a `to` lasted. */
export const lengthOf = ({ from, to }) => Date.parse(to) - Date.parse(from);

/** How much of `gaps` falls between two times in milliseconds. */
const overlap = (start, end, gaps) =>
  gaps.reduce((total, { from, to }) => total + Math.max(0, Math.min(end, Date.parse(to)) - Math.max(start, Date.parse(from))), 0);

/**
 * How long an Omega run was really at work. Omega replaces `startedAt` when it resumes a run, so this counts from when
 * the run was queued, which is moments before it first starts, and leaves out the `gaps` when the crew wasn't running.
 */
export function activeTime({ createdAt, startedAt, endedAt }, gaps, at) {
  if (startedAt === undefined) return 0;
  const start = Date.parse(createdAt);
  const end = Date.parse(endedAt ?? at);
  return Math.max(0, end - start - overlap(start, end, gaps));
}
