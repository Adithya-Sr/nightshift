import { OmegaRuntime, ProviderRegistry, ToolRegistry } from "@future-agi/omega-core";
import { agent, tool } from "@future-agi/omega-sdk";

// Omega has opt-out usage analytics. Findings are sensitive, so keep it off whatever the shell says.
process.env.OMEGA_TELEMETRY = "0";

const HANDOFF_TOOL = "omega_handoff";

/** For agents that run outside a night, which have no folder to keep a trace in. */
export const NO_TRACE = { record() {} };

/**
 * The "model" behind the three agents. It makes no AI calls: it runs an agent's tools in their listed
 * order, then asks Omega for the hand-off that the last tool's result names, if any.
 */
const stepPlanner = {
  id: "step-planner",
  supports: ["text"],
  billing: "free",
  generate: async ({ agent: spec, messages }) => {
    const finished = messages.filter(({ role }) => role === "tool");
    const last = finished.length > 0 ? JSON.parse(finished.at(-1).content) : undefined;
    if (last?.ok === false) throw new Error(`${finished.at(-1).name} failed: ${last.error}`);

    const next = spec.tools.find((name) => !finished.some((message) => message.name === name));
    if (next !== undefined) return call(next, {});
    if (last?.handoff !== undefined) return call(HANDOFF_TOOL, last.handoff);
    return { content: `${spec.name} finished with nothing to hand over.` };
  }
};

const call = (name, args) => ({ content: "", toolCalls: [{ id: `call-${name}`, name, arguments: args }] });

/**
 * An Omega agent that runs `steps` in order, one tool call each. Every step returns JSON. The last
 * one may return `handoff: { agent, reason, payload }`, naming an agent listed in `handoffs`.
 */
export function crewAgent({ id, name, instructions, handoffs, steps }) {
  return agent({
    id,
    name,
    instructions,
    model: stepPlanner.id,
    memory: false,
    handoffs,
    tools: steps.map((step) => tool({ name: step.id, description: step.description, execute: async () => step.run() }))
  });
}

export function createRuntime(agents, trace = NO_TRACE) {
  const tools = new ToolRegistry();
  for (const definition of agents.flatMap((item) => item.tools)) tools.register(definition);
  return new OmegaRuntime({
    tools,
    providers: new ProviderRegistry().register(stepPlanner),
    trace,
    maxTurns: 20, // More than the Scanner's steps plus its hand-off.
    // Omega's tool journal refuses to repeat a call that a crash interrupted. Here repeating it is the
    // recovery: every step reads the findings store first and skips what is already done.
    journal: false
  });
}

/** The problems that an agent's steps reported without failing the run. */
export const reportedErrors = (output) => (output?.toolResults ?? []).flatMap(({ content }) => content?.errors ?? []);

/** The problems left after some runs. A later run of the same agent retries what the earlier one couldn't do, so only its last one counts. */
export function remainingErrors(runs) {
  const lastRuns = new Map(runs.map((run) => [run.agent.id, run]));
  return [...lastRuns.values()].flatMap((run) => (run.status === "failed" ? [`${run.agent.id}: ${run.error}`] : reportedErrors(run.output)));
}

/** Runs one agent by itself. A hand-off it asks for is returned, not followed. */
export async function runAlone(item) {
  const output = await createRuntime([item]).run(item.spec, { input: `Run ${item.spec.name} once.` });
  return { errors: reportedErrors(output), handoff: output.handoff };
}
