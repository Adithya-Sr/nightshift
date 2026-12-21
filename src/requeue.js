const NOTE = "requeued by hand";

/**
 * Sends findings back to work after a person looked at them. Fixes that share a pull request are requeued together:
 * the gate judges them as one, so one of them is sent to the Fixer to correct the branch and the rest wait with it.
 * Returns the ids that are back at work.
 */
export function requeueFindings(store, ids) {
  // All are checked first, so a typo doesn't leave only some of them requeued.
  const findings = [...new Set(ids)].map((id) => {
    const finding = store.get(id);
    if (!finding) throw new Error(`There is no finding ${id}`);
    if (!["failed", "needs_human"].includes(finding.status)) throw new Error(`${id} is ${finding.status}. Only failed and needs_human findings can be requeued.`);
    return finding;
  });

  const requeued = [];
  for (const finding of findings) {
    if (requeued.includes(finding.id)) continue; // Went along with another one from its pull request.
    if (finding.branch === null) {
      store.transition(finding, "retry", { note: NOTE });
      requeued.push(finding.id);
      continue;
    }
    // Its fix is already pushed. Without a gate failure to correct, the Gatekeeper only has to look again.
    const mustCorrect = store.fixBranch(finding.branch).failure_context !== null;
    const together = store.members(finding.branch).filter(({ status }) => status === "needs_human");
    const waiting = mustCorrect ? together.filter(({ id }) => id !== finding.id) : together;
    store.transitionAll(waiting, "pending_gate", { note: NOTE, branchPatch: { failed_gates: 0 } });
    if (mustCorrect) store.transition(finding, "retry", { note: NOTE, branchPatch: { failed_gates: 0 } });
    requeued.push(...together.map(({ id }) => id));
  }
  return requeued;
}
