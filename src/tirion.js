import { exitReason, isTestCheck, rawOutput, timedOutReason, unfinishedCheck } from "./failure.js";
import { run } from "./proc.js";
import { RAW_OUTPUT } from "./usage.js";

/** A run that failed. The message is a short reason, and `output` is everything Tirion printed. */
export class TirionError extends Error {
  constructor(reason, output) {
    super(reason);
    this.name = "TirionError";
    this.output = output;
  }
}

export function tirionArgs({ access, allowNetwork = [], timeoutSeconds }, prompt) {
  return [
    "--timeout",
    String(timeoutSeconds),
    ...(access ? ["--access", access] : []),
    // One flag for all hosts: Tirion refuses to start when it's repeated.
    ...(allowNetwork.length > 0 ? [`--allow-network=${allowNetwork.join(",")}`] : []),
    "--prompt",
    prompt
  ];
}

/**
 * A review reads code that anyone may have written, so it gets less than a fix does: it can only read and
 * search files, never run or change anything, whatever TIRION_ACCESS and TIRION_ALLOW_NETWORK say.
 */
export function reviewArgs({ timeoutSeconds }, prompt) {
  return [
    "--timeout",
    String(timeoutSeconds),
    "--mode",
    "ask",
    "--access",
    "workspace",
    "--prompt-permission-mode",
    "fail-on-ask",
    ...["read_slice", "grep", "glob", "list_dir"].flatMap((name) => ["--allow-tool", name]),
    "--no-subagents",
    "--no-memory-auto-save",
    "--ephemeral",
    "--format",
    "result-json",
    "--prompt",
    prompt
  ];
}

/**
 * Runs one headless Tirion turn in `cwd` and returns its `answer` and raw `output`. `editsBlocked` says whether it was
 * refused an edit: with nobody to ask, Tirion refuses, carries on and still exits 0.
 *
 * Throws if it fails, with one exception. Tirion also exits with an error when its last test run failed, and that can
 * be a flaky test that has nothing to do with the fix. Then `gaveUp` is the reason, and the caller has to run the
 * tests itself before it uses the fix.
 */
export async function runTirion(config, prompt, cwd) {
  return readOutcome(await execute(config, tirionArgs(config, prompt), cwd));
}

/** What runTirion returns or throws for a finished process. */
export function readOutcome(result) {
  const output = rawOutput(result);
  const outcome = { answer: result.stdout.trim(), editsBlocked: wasEditRefused(result.stderr), output };
  if (result.code === 0) return outcome;
  const reason = exitReason(result.code, output);
  const check = unfinishedCheck(output);
  if (check === undefined || !isTestCheck(check)) throw new TirionError(reason, output);
  return { ...outcome, gaveUp: reason };
}

export const wasEditRefused = (stderr) => /^tool: .*, denied: .*capability=edit\b/m.test(stderr);

/**
 * Runs one read-only Tirion turn in `cwd` and returns the JSON it answers with. The answer is checked here
 * because Tirion's own --output-schema is refused for some providers, Claude Code among them.
 */
export async function runTirionReview(config, prompt, schema, cwd) {
  const result = await execute(config, reviewArgs(config, prompt), cwd);
  const output = rawOutput(result);
  if (result.code !== 0) throw new TirionError(exitReason(result.code, output), output);
  let answer;
  try {
    answer = parseAnswer(JSON.parse(result.stdout).final_text ?? "", schema);
  } catch (error) {
    // The run cost something even if its answer can't be used.
    throw new TirionError(error.message, output);
  }
  // For its cost, see usage.js. A symbol isn't saved with the review.
  answer[RAW_OUTPUT] = output;
  return answer;
}

/** Reads the JSON object in an answer, whether or not there is text or a code fence around it. */
export function parseAnswer(text, schema) {
  let answer;
  try {
    answer = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    throw new Error(`Tirion didn't answer with JSON: ${text.slice(0, 200) || "no answer"}`);
  }
  const problem = mismatch(answer, schema, "answer");
  if (problem !== undefined) throw new Error(`Tirion's answer has the wrong shape: ${problem}`);
  return answer;
}

/** The first place where a value doesn't match a schema made of objects, arrays, strings, enums and integers. */
function mismatch(value, schema, path) {
  if (schema.type === "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return `${path} isn't an object`;
    return first(Object.entries(schema.properties), ([key, property]) => mismatch(value[key], property, `${path}.${key}`));
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return `${path} isn't a list`;
    return first([...value.entries()], ([index, item]) => mismatch(item, schema.items, `${path}[${index}]`));
  }
  if (schema.type === "integer") return Number.isInteger(value) ? undefined : `${path} isn't a whole number`;
  if (typeof value !== "string") return `${path} isn't text`;
  return schema.enum && !schema.enum.includes(value) ? `${path} isn't one of ${schema.enum.join(", ")}` : undefined;
}

function first(items, check) {
  for (const item of items) {
    const problem = check(item);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/** Runs Tirion to completion, whatever its exit code. Throws only if it can't start or runs past the deadline. */
export async function execute(config, args, cwd) {
  // Tirion also gets --timeout, so it can plan its time, but it can keep waiting for its own background tasks after
  // that. The deadline is therefore enforced here.
  const result = await run(config.bin, args, { cwd, timeoutMs: config.timeoutSeconds * 1000 });
  if (result.timedOut || result.code === 143) throw new TirionError(timedOutReason(config.timeoutSeconds), rawOutput(result));
  return result;
}
