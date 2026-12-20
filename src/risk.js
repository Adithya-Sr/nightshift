// Sonar's severities, lowest first. Its newer "impact" severities are mapped onto the same scale.
export const SEVERITIES = ["INFO", "MINOR", "MAJOR", "CRITICAL", "BLOCKER"];
const FROM_IMPACT = { INFO: "INFO", LOW: "MINOR", MEDIUM: "MAJOR", HIGH: "CRITICAL", BLOCKER: "BLOCKER" };

/** How the notes of findings start that are held for a person only because they are high risk. */
export const TRIAGE_NOTE = "triage: high risk";
export const GATE_PASSED_NOTE = "the gate passed, but this is high risk";

/** The highest of a Sonar issue's old and new severities, or undefined if it has none that is known. */
export function highestSeverity({ severity, impacts }) {
  const ranks = [severity, ...(impacts ?? []).map((impact) => FROM_IMPACT[impact.severity])].map((name) => SEVERITIES.indexOf(name));
  return SEVERITIES[Math.max(...ranks)];
}

/**
 * The triage rule: why a finding is too risky to fix and merge unattended. No reasons means low risk.
 * It judges the problem, not the fix, so it can run before any work starts.
 */
export function riskReasons({ type, detail }, { severity: threshold, paths }) {
  const reasons = [];
  if (type === "attack_surface") reasons.push("its fix changes network configuration");
  if (type === "hotspot") reasons.push("Sonar can't tell whether it's safe, so a person has to decide");
  if (type === "code_bug") reasons.push("it was found by an AI review, which can be wrong");
  if (type === "cve") {
    const highest = highestSeverity(detail);
    if (highest === undefined) reasons.push("its severity is unknown");
    else if (SEVERITIES.indexOf(highest) >= SEVERITIES.indexOf(threshold)) reasons.push(`severity ${highest} is at or above ${threshold}`);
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
