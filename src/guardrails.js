import { count } from "./markdown.js";
import { GATE_PASSED_NOTE, TRIAGE_NOTE } from "./risk.js";

/** Where a held finding goes once guardrails are off, or undefined if it isn't the guardrails that hold it. */
function releasedStatus({ status, attempt }, note, retryLimit) {
  if (status === "needs_human" && note.startsWith(TRIAGE_NOTE)) return "retry";
  // Its fix is already in a PR, so only the merge is left. The Gatekeeper checks the gate again first.
  if (status === "needs_human" && note.startsWith(GATE_PASSED_NOTE)) return "pending_gate";
  // Limited, so a fix that can't work doesn't cost a Tirion run every night.
  if (status === "failed" && attempt < retryLimit) return "retry";
  return undefined;
}

/**
 * With GUARDRAILS=FALSE, puts findings from earlier nights back to work: those held only because they are high
 * risk, and failed fixes with attempts left. Findings that failed the quality gate too often, or whose PR has a
 * conflict or was closed, stay with a person. Repeating this after a crash is safe.
 */
export function releaseHeldFindings({ config, store, log }) {
  let released = 0;
  for (const finding of store.listWithDocs()) {
    if (finding.present === 0) continue; // No longer found, so there is nothing to fix.
    const note = store.transitions(finding.id).at(-1).note ?? "";
    const to = releasedStatus(finding, note, config.retryLimit);
    if (to === undefined) continue;
    store.transition(finding, to, { note: "guardrails are off: released without a person" });
    released += 1;
  }
  log(`scanner: guardrails are off, released ${count(released, "held finding")}`);
  return released;
}
