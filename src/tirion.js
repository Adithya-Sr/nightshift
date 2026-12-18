import { run, tail } from "./proc.js";

export function tirionArgs({ access, allowNetwork, timeoutSeconds }, prompt) {
  return [
    "--timeout",
    String(timeoutSeconds),
    ...(access ? ["--access", access] : []),
    ...(allowNetwork ? [`--allow-network=${allowNetwork}`] : []),
    "--prompt",
    prompt
  ];
}

/** Runs one headless Tirion turn in `cwd`. Throws unless it exits 0. */
export async function runTirion(config, prompt, cwd) {
  // Tirion stops itself at --timeout. The extra minute is for a process that doesn't.
  const result = await run(config.bin, tirionArgs(config, prompt), { cwd, timeoutMs: (config.timeoutSeconds + 60) * 1000 });
  if (result.code !== 0) {
    const reason = result.timedOut || result.code === 143 ? "timed out" : `exited with code ${result.code}`;
    throw new Error(`Tirion ${reason}: ${tail(result)}`);
  }
}
