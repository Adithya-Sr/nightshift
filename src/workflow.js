import { AgentWorkflowRunner, OmegaRuntime, ToolRegistry, defineWorkflow, toolStep } from "@future-agi/omega-core";
import { tool } from "@future-agi/omega-sdk";

// Omega has opt-out usage analytics. Findings are sensitive, so keep it off whatever the shell says.
process.env.OMEGA_TELEMETRY = "0";

/**
 * Runs an agent as an Omega workflow: one tool step per unit of work, in order. Each step's `run`
 * reads its work from the findings store, which is what makes starting again after a crash safe.
 * Returns each step's result by step id, and rejects if a step throws.
 */
export async function runAgent({ id, name, steps }) {
  const tools = new ToolRegistry();
  const results = {};
  let failure;
  for (const step of steps) {
    tools.register(
      tool({
        name: step.id,
        description: step.description,
        execute: async () => {
          try {
            results[step.id] = await step.run();
            return { ok: true };
          } catch (error) {
            failure = error;
            throw error;
          }
        }
      })
    );
  }
  const { workflow } = defineWorkflow({ id, name, steps: steps.map((step) => toolStep(step.id, step.id, { arguments: {} })) });
  const run = await new AgentWorkflowRunner({ runtime: new OmegaRuntime({ tools }) }).run(workflow, { input: {} });
  if (run.status !== "succeeded") {
    throw failure ?? new Error(`${name} ended ${run.status}: ${run.steps.find(({ error }) => error)?.error ?? "no reason given"}`);
  }
  return results;
}
