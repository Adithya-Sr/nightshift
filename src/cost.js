import { count, table } from "./markdown.js";

// What Tirion cost, and an estimate of what the merged fixes are worth. Costs are what Tirion reported, in US dollars.
// The value is an estimate from HOURS_SAVED_PER_FIX and ENGINEER_HOURLY_COST.

const FAILED = new Set(["failed", "retry", "needs_human"]);
const sum = (numbers) => numbers.reduce((total, value) => total + value, 0);

export const money = (amount, currency = "USD") => (currency === "USD" ? `$${amount.toFixed(2)}` : `${amount.toFixed(2)} ${currency}`);

/** Totals of some stored Tirion runs: how many, what those with a known cost cost, how many have none, and seconds. */
export function summarizeRuns(runs) {
  const known = runs.filter(({ cost_usd: cost }) => cost !== null);
  return {
    runs: runs.length,
    cost: sum(known.map(({ cost_usd: cost }) => cost)),
    unknown: runs.length - known.length,
    seconds: sum(runs.map(({ started_at: start, ended_at: end }) => Math.max(0, Date.parse(end) - Date.parse(start)) / 1000))
  };
}

/** A cost for a report. Runs without a cost line make it a lower bound, never a guess. */
export function costText({ runs, cost, unknown }) {
  if (runs > 0 && unknown === runs) return "unknown";
  return unknown > 0 ? `at least ${money(cost)}` : money(cost);
}

/** What the Tirion runs of each finding cost, by finding id. */
export function fixCosts(store, ids) {
  const wanted = new Set(ids);
  const runs = store.tirionRuns().filter(({ kind, finding_id: id }) => kind === "fix" && wanted.has(id));
  return new Map([...wanted].map((id) => [id, summarizeRuns(runs.filter(({ finding_id: own }) => own === id))]));
}

/** "Tirion cost $0.39 over 2 runs", or undefined when no run of the fix was recorded. */
export function fixCostText(summary) {
  if (summary === undefined || summary.runs === 0) return undefined;
  return `Tirion cost ${costText(summary)}${summary.runs > 1 ? ` over ${summary.runs} runs` : ""}`;
}

/** The numbers for runs since `since`, or for all runs if it's undefined. `value` is config.value. */
function numbersFor(store, value, since) {
  const all = store.tirionRuns();
  const inWindow = since === undefined ? all : all.filter(({ started_at: at }) => at >= since);
  const transitions = Map.groupBy(store.transitionsAfter(0), ({ finding_id: id }) => id);
  const findings = new Map(store.list().map((finding) => [finding.id, finding]));
  const merged = [...findings.values()].filter(({ id, status }) => {
    if (status !== "done") return false;
    return since === undefined || (transitions.get(id) ?? []).some(({ to_status: to, at }) => to === "done" && at >= since);
  });
  const mergedIds = new Set(merged.map(({ id }) => id));
  const fixRuns = inWindow.filter(({ kind }) => kind === "fix");
  const attemptFailed = ({ finding_id: id, attempt }) =>
    findings.get(id)?.status === "dropped" || (transitions.get(id) ?? []).some((change) => change.attempt === attempt && FAILED.has(change.to_status));
  // A merged fix costs all its attempts, also those of an earlier night.
  const mergedRuns = summarizeRuns(all.filter(({ kind, finding_id: id }) => kind === "fix" && mergedIds.has(id)));
  const total = summarizeRuns(inWindow);
  const hours = merged.length * value.hoursPerFix;
  const worth = hours * value.hourlyCost;
  return {
    total,
    merged: merged.length,
    perMerged: merged.length === 0 ? undefined : { ...mergedRuns, cost: mergedRuns.cost / merged.length },
    failed: summarizeRuns(fixRuns.filter(attemptFailed)),
    reviews: summarizeRuns(inWindow.filter(({ kind }) => kind !== "fix")),
    hours,
    worth,
    ratio: total.cost > 0 && value.currency === "USD" ? worth / total.cost : undefined
  };
}

/** The cost and value of the runs since `since` (tonight) and of all runs so far. */
export function costValue({ store, value, since }) {
  return { tonight: since === undefined ? undefined : numbersFor(store, value, since), soFar: numbersFor(store, value, undefined) };
}

function ratioText(numbers, value) {
  if (value.currency !== "USD") return `not compared: the value is in ${value.currency}, Tirion's cost in USD`;
  if (numbers.ratio === undefined) return numbers.total.runs === 0 ? "-" : "unknown";
  return `${numbers.total.unknown > 0 ? "at most " : ""}${numbers.ratio.toFixed(1)} to 1`;
}

/** The "Cost and value" section, as Markdown parts. */
export function costSection({ tonight, soFar }, value, tonightLabel = "Tonight") {
  const columns = tonight === undefined ? [soFar] : [tonight, soFar];
  const row = (label, cell) => [label, ...columns.map((numbers) => cell(numbers))];
  const runs = (numbers) => `${numbers.total.runs}${numbers.total.unknown > 0 ? `, ${numbers.total.unknown} without a cost line` : ""}`;
  const rows = [
    row("Tirion cost", (numbers) => costText(numbers.total)),
    row("Tirion runs", runs),
    row("Tirion time", (numbers) => `${Math.round(numbers.total.seconds / 60)} min`),
    row("Merged fixes", (numbers) => String(numbers.merged)),
    row("Cost per merged fix, with all its attempts", (numbers) => (numbers.perMerged === undefined ? "-" : costText(numbers.perMerged))),
    row("Cost of failed attempts", (numbers) => costText(numbers.failed)),
    row("Cost of code reviews", (numbers) => costText(numbers.reviews)),
    row("Engineer hours saved (estimate)", (numbers) => `${numbers.hours.toFixed(1)} h`),
    row("Value of those hours (estimate)", (numbers) => money(numbers.worth, value.currency)),
    row("Value to cost (estimate)", (numbers) => ratioText(numbers, value))
  ];
  const unknown = soFar.total.unknown;
  return [
    "## Cost and value",
    table(["", ...(tonight === undefined ? [] : [tonightLabel]), "So far"], rows),
    [
      `Costs are what Tirion reported at the end of each run, in US dollars.${unknown > 0 ? ` ${count(unknown, "run")} printed no cost, so the totals are lower than the real cost.` : ""}`,
      `**The value is an estimate from the settings, not a measurement:** each merged fix saves ${value.hoursPerFix} hours of an engineer who costs ${money(value.hourlyCost, value.currency)} an hour (\`HOURS_SAVED_PER_FIX\`, \`ENGINEER_HOURLY_COST\`, \`CURRENCY\`).`
    ].join(" ")
  ];
}
