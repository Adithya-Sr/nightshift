import { setTimeout as sleep } from "node:timers/promises";
import { runFixer } from "./agents/fixer.js";
import { runGatekeeper } from "./agents/gatekeeper.js";
import { runScanner } from "./agents/scanner.js";

/**
 * One night: scan once, then alternate Fixer and Gatekeeper until nothing is in flight or nothing has
 * moved for GATE_WAIT_MINUTES. Findings still waiting then are picked up by the next run.
 */
export async function runCrew(ctx) {
  const { config, store, log } = ctx;
  const { errors: scanErrors } = await runScanner(ctx);
  let lastSeq = store.lastTransitionSeq();
  let lastProgress = Date.now();
  for (;;) {
    const fixer = await runFixer(ctx);
    const gatekeeper = await runGatekeeper(ctx);
    const errors = [...scanErrors, ...fixer.errors, ...gatekeeper.errors];
    const open = store.list("new", "retry", "in_progress", "pending_gate");
    if (open.length === 0) return { errors };

    const seq = store.lastTransitionSeq();
    if (seq !== lastSeq) {
      lastSeq = seq;
      lastProgress = Date.now();
    } else if (Date.now() - lastProgress >= config.waitMs) {
      log(`crew: stopping with ${open.length} finding(s) still open; the next run resumes them`);
      return { errors };
    }
    // Work the Gatekeeper just sent back doesn't need to wait for the next poll.
    if (!open.some(({ status }) => status === "retry")) await sleep(config.pollMs);
  }
}
