// Sonar's severities, lowest first. Its newer "impact" severities are mapped onto the same scale.
export const SEVERITIES = ["INFO", "MINOR", "MAJOR", "CRITICAL", "BLOCKER"];
const FROM_IMPACT = { INFO: "INFO", LOW: "MINOR", MEDIUM: "MAJOR", HIGH: "CRITICAL", BLOCKER: "BLOCKER" };

/**
 * The triage rule: why a finding is too risky to fix and merge unattended. No reasons means low risk.
 * It judges the problem, not the fix, so it can run before any work starts.
 */
export function riskReasons({ type, detail }, { severity: threshold, paths }) {
  const reasons = [];
  if (type === "attack_surface") reasons.push("its fix changes network configuration");
  if (type === "cve") {
    const ranks = [detail.severity, ...(detail.impacts ?? []).map(({ severity }) => FROM_IMPACT[severity])].map((name) => SEVERITIES.indexOf(name));
    const highest = Math.max(...ranks);
    if (highest === -1) reasons.push("its severity is unknown");
    else if (highest >= SEVERITIES.indexOf(threshold)) reasons.push(`severity ${SEVERITIES[highest]} is at or above ${threshold}`);
  }
  // A Sonar component is "<project key>:<path>". The key is dropped so that its name can't match.
  const component = detail.component ?? "";
  const places = [component.slice(component.lastIndexOf(":") + 1), detail.file, detail.classname].filter(Boolean);
  for (const place of places) {
    const match = paths.find((part) => place.toLowerCase().includes(part));
    if (match !== undefined) reasons.push(`${place} matches the sensitive path "${match}"`);
  }
  return reasons;
}
