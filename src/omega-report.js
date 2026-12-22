import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { FileTraceSink } from "@future-agi/omega-core";
import { placesTable, sourceName } from "./fix-prs.js";
import { interruptionText, isSilence, silenceText } from "./gaps.js";
import { replaceFile } from "./log.js";
import { count, line, table } from "./markdown.js";
import { activeTime, duration } from "./time.js";

const LOGS = "omega-logs";
const HANDOFF_TOOL = "omega_handoff";

/** "night-20261219T203000Z" becomes "2026-12-19_20-30-00_UTC", so folders sort by date and time. */
export function reportFolder(night) {
  const match = /^night-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(night);
  if (!match) return night;
  const [, year, month, day, hour, minute, second] = match;
  return `${year}-${month}-${day}_${hour}-${minute}-${second}_UTC`;
}

/**
 * Keeps Omega's own record of each night in omega-reports/<date-time>/:
 *   report.md                   the night told from Omega's data
 *   omega-logs/trace.json       every event Omega traced, written by Omega's FileTraceSink as it happens
 *   omega-logs/timeline.log     the same events, one readable line each
 *   omega-logs/runs.json        Omega's durable run records, with every step, hand-off and checkpoint
 * `trace` is the trace sink to give Omega. Failing to write here never stops the crew.
 */
export class OmegaReports {
  #reportsDir;
  #print;
  #sink;
  #dir;
  #early = [];
  #warned = false;

  constructor({ reportsDir, log }) {
    this.#reportsDir = reportsDir;
    this.#print = log;
  }

  trace = {
    record: async (event) => {
      // Omega queues a night's first run before that night is open here.
      if (this.#sink === undefined) this.#early.push(event);
      else await this.#attempt("trace.json", () => this.#sink.record(event));
    }
  };

  async open(night) {
    const dir = join(this.#reportsDir, reportFolder(night));
    if (this.#dir === dir) return;
    this.#dir = dir;
    this.#warned = false;
    this.#sink = new FileTraceSink(join(dir, LOGS, "trace.json"));
    for (const event of this.#early.splice(0)) await this.trace.record(event);
  }

  close() {
    this.#sink = undefined;
    this.#dir = undefined;
  }

  /** Writes the report and the logs next to it. Returns the report's path, or undefined if that failed. */
  async write(facts) {
    const { runs } = facts;
    const file = join(this.#dir, "report.md");
    return this.#attempt("report.md", async () => {
      const events = await this.#sink.list();
      mkdirSync(join(this.#dir, LOGS), { recursive: true });
      replaceFile(join(this.#dir, LOGS, "runs.json"), `${JSON.stringify(runs, null, 2)}\n`);
      replaceFile(join(this.#dir, LOGS, "timeline.log"), renderTimeline(events));
      replaceFile(file, renderOmegaReport({ ...facts, events }));
      return file;
    });
  }

  async #attempt(name, work) {
    try {
      return await work();
    } catch (error) {
      // Once per night is enough: a full disk would otherwise print this for every event.
      if (!this.#warned) this.#print(`omega: couldn't write ${name} in ${this.#dir}: ${error.message}`);
      this.#warned = true;
      return undefined;
    }
  }
}

const DETAILS = ["name", "ok", "durationMs", "reason", "error", "status", "turn", "findingId", "event", "scopes", "recalled", "lessons"];

/** One line per trace event: when, which agent, what, and the few details that matter. */
export function renderTimeline(events) {
  const agents = new Map();
  for (const { runId, data } of events) if (data.agentId !== undefined) agents.set(runId, data.agentId);
  return events
    .map(({ timestamp, runId, kind, data }) => {
      const details = DETAILS.filter((key) => data[key] !== undefined).map((key) => `${key}=${JSON.stringify(data[key])}`);
      return `${timestamp} ${(agents.get(runId) ?? "-").padEnd(10)} ${[kind.padEnd(24), ...details].join(" ").trimEnd()}\n`;
    })
    .join("");
}

const dateTime = (iso) =>
  `${new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).replace(" at ", ", ")} UTC`;
const capital = (text) => text.slice(0, 1).toUpperCase() + text.slice(1);
const inWords = (id) => capital(id.replaceAll("_", " "));
const sentence = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);
const recoveries = ({ checkpoints }) => checkpoints.filter(({ metadata }) => metadata?.recoveredAt !== undefined).length;

/** The steps an agent finished. A run that failed or is still going has no output, but Omega saved its last turn. */
function stepsOf({ output, checkpoints }) {
  const saved = checkpoints.findLast(({ metadata }) => metadata?.omegaDurableTurn !== undefined)?.metadata.omegaDurableTurn;
  return (output?.toolResults ?? saved?.toolResults ?? []).filter(({ name }) => name !== HANDOFF_TOOL);
}

/** The rows on time: the night's active time, each agent's over all its runs, and every interruption. */
function timeRows({ runs, gaps, active, missed, timeOf }) {
  return [
    ["Active time of the night", duration(active)],
    ...(missed > 0 ? [["Time without activity", duration(missed)]] : []),
    ...[...Map.groupBy(runs, ({ agent }) => agent.id).values()].map((own) => [`${own[0].agent.name}, ${count(own.length, "run")}`, duration(sum(own.map((run) => timeOf(run))))]),
    ...gaps.map((gap, index) => [`Interruption ${index + 1}${gap.automatic ? " (automatic restart)" : ""}`, interruptionText(gap)])
  ];
}

/** What Omega's memory gained tonight, and which fixes were given lessons from it. */
function learnedSection({ recorded, used }) {
  const parts = ["## What the crew learned"];
  if (recorded.length === 0 && used.length === 0) return [...parts, "Nothing new tonight, and no fix was given a lesson from an earlier attempt."];
  const about = ({ rule, type }) => (rule ? `Rule \`${line(rule)}\`` : `Type ${line(type)}`);
  const byRule = [...Map.groupBy(recorded, about)].sort(([a], [b]) => (a < b ? -1 : 1));
  const rows = byRule.flatMap(([label, lessons]) => lessons.map(({ text, event, findingId }) => [label, line(event ?? ""), line(text), `\`${findingId}\``]));
  parts.push(
    "### Lessons recorded tonight",
    rows.length === 0 ? "None." : table(["About", "Learned from", "Lesson", "Finding"], rows),
    "### Fixes that used an earlier lesson",
    used.length === 0
      ? "None."
      : table(["Finding", "Attempt", "Lessons it was given"], used.map(({ findingId, attempt, lessons }) => [`\`${findingId}\``, attempt, lessons.map(({ text }) => line(text)).join("<br>")]))
  );
  return parts;
}

/** One line per interruption. */
function interruptionList(gaps) {
  const lines = gaps.map((gap) => {
    const silence = gap.restarted && isSilence(gap) ? ` (${silenceText(gap)})` : "";
    return `- ${interruptionText(gap)}${silence}`;
  });
  return lines.length === 0 ? [] : [lines.join("\n")];
}

/** The agents as a Mermaid sequence diagram, which GitHub and most Markdown viewers draw. */
function diagram(runs, finished, timeOf) {
  // Punctuation such as ; and # has a meaning in Mermaid.
  const plain = (text) => text.replace(/[^\p{L}\p{N} (),./-]+/gu, " ").trim();
  const names = new Map(runs.flatMap(({ agent }) => [[agent.id, agent.name]]));
  const lines = ["sequenceDiagram", "  participant omega as Omega scheduler", ...[...names].map(([id, name]) => `  participant ${id} as ${name}`)];
  lines.push(`  omega->>${runs[0].agent.id}: start the night`);
  for (const run of runs) {
    lines.push(`  Note over ${run.agent.id}: ${[run.status, ...(run.endedAt ? [duration(timeOf(run))] : [])].join(", ")}`);
    const handoff = run.output?.handoff;
    if (handoff && names.has(handoff.toAgentId)) lines.push(`  ${run.agent.id}->>${handoff.toAgentId}: ${plain(handoff.reason)}`);
  }
  if (finished) lines.push(`  ${runs.at(-1).agent.id}-->>omega: night finished`);
  return `\`\`\`mermaid\n${lines.join("\n")}\n\`\`\``;
}

function agentSection(run, index, timeOf) {
  const steps = stepsOf(run);
  const interrupted = recoveries(run);
  const parts = [`### ${index + 1}. ${run.agent.name}`, line(run.agent.instructions)];
  const state = run.endedAt ? `It ${run.status} after ${duration(timeOf(run))}.` : `This run is ${run.status}.`;
  parts.push(`${state}${interrupted > 0 ? ` It was interrupted ${count(interrupted, "time")}, and Omega resumed it from its last saved step.` : ""}`);
  if (run.error) parts.push(`> **Error:** ${line(run.error)}`);
  if (steps.length > 0) {
    const rows = steps.map(({ name, ok, content, error, metadata }) => {
      const problems = content?.errors ?? [];
      const result = !ok ? "Failed" : problems.length > 0 ? count(problems.length, "error") : content?.skipped ? "Skipped" : "Done";
      const said = error ?? [content?.summary, content?.handoff?.reason, ...problems].filter(Boolean).join(" ");
      return [inWords(name), result, metadata?.durationMs === undefined ? "" : duration(metadata.durationMs), line(capital(said))];
    });
    parts.push(table(["Step", "Result", "Time", "What it reported"], rows));
  }
  const handoff = run.output?.handoff;
  if (handoff) parts.push(`**Handed over to the ${inWords(handoff.toAgentId)}:** ${line(handoff.reason)}.`);
  else if (run.status === "succeeded") parts.push("**Handed over to nobody:** there was nothing left to pass on.");
  return parts;
}

/**
 * The report. Agents, steps, times, hand-offs and recoveries come from Omega's run records (`runs`, oldest first)
 * and trace (`events`). Omega doesn't know what became of each bug, so `outcome`, `places` (the pull
 * requests it checked and fixed), `sections` (see morning.js) and `tasks` come from the findings store, and `learned`
 * from Omega's memory and the findings store. So do `gaps`,
 * when the crew wasn't at work: Omega only knows when it resumed a run, not when that run was cut off.
 */
export function renderOmegaReport({ night, runs, events, running, at, gaps, outcome, places, baseBranch, sections, learned = { recorded: [], used: [] }, cost = [], tasks, summaryPath }) {
  const [first] = runs;
  const last = runs.at(-1);
  const byHand = first.metadata.durableTaskScheduleCadence === "manual";
  const handoffs = runs.filter(({ output }) => output?.handoff !== undefined).length;
  const steps = runs.flatMap(stepsOf).length;
  const recovered = sum(runs.map(recoveries));
  const automatic = gaps.filter((gap) => gap.automatic).length;
  const timeOf = (run) => activeTime(run, gaps, at);
  const wholeNight = { createdAt: first.createdAt, startedAt: first.startedAt, endedAt: running ? undefined : last.endedAt };
  const active = timeOf(wholeNight);
  const missed = activeTime(wholeNight, [], at) - active;
  const failed = !running && last.status !== "succeeded";
  const total = last.endedAt ? Date.parse(last.endedAt) - Date.parse(first.createdAt) : undefined;
  const state = running ? "In progress or interrupted" : failed ? `Stopped: the ${last.agent.name} ${last.status}` : "Finished";
  const crew = [...new Set(runs.map(({ agent }) => `the ${agent.name}`))];

  const took = total === undefined || running ? "" : `, in ${duration(total)}`;
  const activePart = took !== "" && gaps.length > 0 ? `, of which it was active for ${duration(active)}` : "";

  const results = [
    `found ${count(outcome.found, "new problem")}`,
    ...(outcome.merged > 0 ? [`merged ${count(outcome.merged, "fix", "fixes")}`] : []),
    ...(outcome.failed > 0 ? [`couldn't fix ${outcome.failed}`] : []),
    ...(outcome.sentToYou > 0 ? [`sent ${outcome.sentToYou} to you`] : []),
    ...(outcome.awaiting > 0 ? [`has ${count(outcome.awaiting, "fix", "fixes")} waiting for your approval`] : [])
  ];
  const checked = places.filter(({ source }) => source !== undefined).map(({ source }) => line(sourceName(source)));
  const story = [
    byHand ? `This night was started by hand on ${dateTime(first.createdAt)}.` : `Omega's scheduler started this night on ${dateTime(first.createdAt)}.`,
    `It ran ${sentence(crew)}, with ${count(handoffs, "hand-off")} between agents${took}${activePart}.`,
    ...(checked.length > 0 ? [`It checked ${sentence(checked)}.`] : []),
    `${running ? "So far, the" : "The"} crew ${sentence(results)}.`,
    ...(automatic > 0 ? [`The supervisor of \`npm start\` restarted the crew process automatically ${count(automatic, "time")}.`] : []),
    ...(gaps.length > 0 ? [`The crew was interrupted ${count(gaps.length, "time")}, and Omega picked the work up where it stopped.`] : []),
    outcome.open === 0 ? "No known problem is left open." : `${count(outcome.open, "problem")} ${outcome.open === 1 ? "is" : "are"} open in total.`
  ];

  const parts = [`# Night shift report`, `**${dateTime(first.createdAt)}** · ${state}`, story.join(" ")];
  if (running) parts.push("> This report isn't final. If the crew isn't running, `npm run night` continues the night.");
  parts.push(
    "## At a glance",
    table(
      ["Agent runs", "Steps completed", "Hand-offs", "Recoveries", "Automatic restarts", "Found", "Merged", "Fix failed", "Sent to you", "Waiting for approval", "Open now"],
      [[runs.length, steps, handoffs, recovered, automatic, outcome.found, outcome.merged, outcome.failed, outcome.sentToYou, outcome.awaiting, outcome.open]]
    ),
    table(["Time", "This night, in UTC"], timeRows({ runs, gaps, active, missed, timeOf })),
    ...sections,
    ...learnedSection(learned),
    ...cost,
    ...(places.length > 0 ? ["## Pull requests", placesTable(places, baseBranch)] : []),
    "## How the night unfolded",
    diagram(runs, !running && !failed, timeOf),
    ...interruptionList(gaps),
    "## What each agent did",
    ...runs.flatMap((run, index) => agentSection(run, index, timeOf)),
    "## What to do",
    tasks.length === 0 ? "Nothing. Enjoy your coffee." : tasks.map((title, index) => `${index + 1}. ${title}`).join("\n")
  );
  if (tasks.length > 0) parts.push(`The details and the commands to run are in [the night's summary](${summaryPath}).`);

  const toolCalls = events.filter(({ kind }) => kind === "tool.finished").length;
  parts.push(
    "## How Omega ran it",
    table(
      ["What Omega did", "This night"],
      [
        ["Schedule", byHand ? "Started by hand, through Omega's scheduler" : `\`${first.metadata.durableTaskScheduleId}\`, due ${dateTime(first.metadata.durableTaskScheduleDueState.nextRunAt)}`],
        ["Night", `\`${night}\``],
        ["Durable runs", `${runs.length}, each saved after every step`],
        ["Hand-offs", `${handoffs}, each checked against the agents that may receive work`],
        ["Crash recoveries", String(recovered)],
        ["Trace", `${count(events.length, "event")}, including ${count(toolCalls, "tool call")}`]
      ]
    ),
    table(["Run", "Agent", "Status", "Omega run id"], runs.map(({ agent, status, id }, index) => [index + 1, agent.name, status, `\`${id}\``])),
    "## Omega logs",
    [
      `- [timeline.log](${LOGS}/timeline.log): everything Omega did, one line per event`,
      `- [trace.json](${LOGS}/trace.json): the same events in full`,
      `- [runs.json](${LOGS}/runs.json): Omega's record of every run, step and hand-off`
    ].join("\n")
  );
  return `${parts.join("\n\n")}\n`;
}
