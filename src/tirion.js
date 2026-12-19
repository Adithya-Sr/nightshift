import { run, tail } from "./proc.js";

/** How a failed fix's note starts when Tirion was refused an edit, and the note when it changed nothing. */
export const EDITS_BLOCKED = "Tirion wasn't allowed to edit files";
export const NO_CHANGES = "Tirion finished without changing any files";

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
 * Runs one headless Tirion turn in `cwd`. Throws unless it exits 0. Returns its answer, and whether it was refused
 * an edit: with nobody to ask, Tirion refuses, carries on and still exits 0.
 */
export async function runTirion(config, prompt, cwd) {
  const { stdout, stderr } = await execute(config, tirionArgs(config, prompt), cwd);
  return { answer: stdout.trim(), editsBlocked: wasEditRefused(stderr) };
}

export const wasEditRefused = (stderr) => /^tool: .*, denied: .*capability=edit\b/m.test(stderr);

/** Why a fix that changed nothing failed, in Tirion's own words where it gave any. */
export function noChangesReason({ answer, editsBlocked } = {}) {
  return `${editsBlocked ? EDITS_BLOCKED : NO_CHANGES}${answer ? `. It said: ${answer.slice(0, 2000)}` : ""}`;
}

/**
 * Runs one read-only Tirion turn in `cwd` and returns the JSON it answers with. The answer is checked here
 * because Tirion's own --output-schema is refused for some providers, Claude Code among them.
 */
export async function runTirionReview(config, prompt, schema, cwd) {
  const { stdout } = await execute(config, reviewArgs(config, prompt), cwd);
  return parseAnswer(JSON.parse(stdout).final_text ?? "", schema);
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

async function execute(config, args, cwd) {
  // Tirion stops itself at --timeout. The extra minute is for a process that doesn't.
  const result = await run(config.bin, args, { cwd, timeoutMs: (config.timeoutSeconds + 60) * 1000 });
  if (result.code !== 0) {
    const reason = result.timedOut || result.code === 143 ? "timed out" : `exited with code ${result.code}`;
    throw new Error(`Tirion ${reason}: ${tail(result)}`);
  }
  return result;
}
