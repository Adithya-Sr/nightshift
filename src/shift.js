/** For NIGHT_HOURS=0, and for agents that run outside a night: work until nothing is left to do. */
export const UNTIMED = { timed: false, isOver: () => false, isScanDue: () => false };

/**
 * What the agents of a timed night ask about its time. Everything is read from the store, so a crew that restarts
 * keeps to the same end and the same scan interval.
 */
export function createShift({ config, store, now }) {
  if (!config.nightMs) return UNTIMED;
  const passedSince = (iso) => now().getTime() - Date.parse(iso);
  return {
    timed: true,
    isOver: () => passedSince(store.getScanState(`night:${store.getScanState("open_night")}`).startedAt) >= config.nightMs,
    // Counted from the end of the last scan, so that a scan slower than the interval still leaves time for fixes.
    isScanDue: () => passedSince(store.getScanState("last_run")?.at ?? 0) >= config.scanIntervalMs
  };
}
