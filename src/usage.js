// What each Tirion run cost, read from the summary line Tirion prints at the end of a session, such as
//   session tirion: incomplete after 1m 21s, 16 tool calls, ..., claude-opus-5-5, 220,174 input and 3,446 output tokens, $0.39, session sess_...
// A run whose output has no such line is stored as unknown. Nothing is estimated.

/** The raw output of a review, on the answer it returns. A symbol, so that it isn't saved with the answer. */
export const RAW_OUTPUT = Symbol("raw output");
const RECORDS = Symbol("records usage");

const USAGE = /([A-Za-z0-9][\w.:/@-]*), ([\d,]+) input and ([\d,]+) output tokens(?:, \$(\d[\d,]*(?:\.\d+)?))?/g;
const number = (text) => Number(text.replaceAll(",", ""));

/** The model, tokens and cost in US dollars of a run's output, from its last summary line. Each is null if unknown. */
export function parseUsage(output) {
  const match = [...String(output ?? "").matchAll(USAGE)].at(-1);
  if (match === undefined) return { model: null, inputTokens: null, outputTokens: null, costUsd: null };
  const [, model, input, out, cost] = match;
  return { model, inputTokens: number(input), outputTokens: number(out), costUsd: cost === undefined ? null : number(cost) };
}

/**
 * Wraps `tirion` and `tirionReview` so that every run is stored with what it cost, whether it succeeded or not. A fix
 * run's last argument is { kind: "fix", findingId, attempt }, a review's { kind: "code_review" } or
 * { kind: "pr_review", prNumber }. Functions that are wrapped already are returned as they are.
 */
export function recordingTirion({ store, now = () => new Date(), log = () => {} }, { tirion, tirionReview }) {
  const record = async (subject = {}, work) => {
    const startedAt = now().toISOString();
    const save = (outcome, output) => {
      try {
        store.saveTirionRun({ kind: subject.kind ?? "fix", findingId: subject.findingId, attempt: subject.attempt, prNumber: subject.prNumber, startedAt, endedAt: now().toISOString(), outcome, ...parseUsage(output) });
      } catch (error) {
        log(`usage: couldn't store the cost of a Tirion run: ${error.message}`);
      }
    };
    try {
      const result = await work();
      save("finished", result?.output ?? result?.[RAW_OUTPUT]);
      return result;
    } catch (error) {
      save("failed", error.output);
      throw error;
    }
  };
  const wrap = (fn, run) => {
    if (fn === undefined || fn[RECORDS]) return fn;
    return Object.assign(run, { [RECORDS]: true });
  };
  return {
    tirion: wrap(tirion, (prompt, cwd, label, subject) => record(subject, () => tirion(prompt, cwd, label, subject))),
    tirionReview: wrap(tirionReview, (prompt, schema, cwd, label, subject) => record(subject, () => tirionReview(prompt, schema, cwd, label, subject)))
  };
}
