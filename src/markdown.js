import { extname } from "node:path";
import { decode } from "./junit.js";
import { SEVERITIES } from "./risk.js";

const KINDS = ["Vulnerability", "Security hotspot", "Network exposure", "Bug", "Flaky test", "Sonar issue", "Code smell"];
const CONTEXT_LINES = 3;
const MAX_SNIPPET_LINES = 30;

/** Text from Sonar, Tirion or a PR. Links, images and HTML are shown as text, except inside code. */
function prose(text) {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/[<[]/g, "\\$&")))
    .join("")
    .trim();
}

const line = (text) => prose(text.replace(/\s+/g, " ")).replaceAll("|", "\\|");

/** Code between fences that are longer than any run of backticks inside it. */
function fence(code, language = "") {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  const marks = "`".repeat(longest + 1);
  return `${marks}${language}\n${code}\n${marks}`;
}

const stripTags = (html) => html.replace(/<[^>]+>/g, "");

/** Sonar describes its rules in simple HTML. */
export function htmlToMarkdown(html) {
  const code = [];
  // A private-use character marks kept code, because HTML from Sonar never contains one.
  const keep = (markdown) => `\uE000${code.push(markdown) - 1}\uE000`;
  return html
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, body) => `\n\n${keep(fence(decode(stripTags(body)).replace(/^\n+|\s+$/g, "")))}\n\n`)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, body) => keep(`\`${decode(stripTags(body))}\``))
    .replace(/<h\d[^>]*>([\s\S]*?)<\/h\d>/gi, "\n\n**$1**\n\n")
    .replace(/(<\/p>)?\s*<\/li>\s*/gi, "")
    .replace(/<li[^>]*>\s*/gi, "\n- ")
    .replace(/<\/(p|ul|ol|div)>|<br\s*\/?>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n-\s+/g, "\n- ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\uE000(\d+)\uE000/g, (_, index) => code[index])
    .trim();
}

/** The lines around a problem, numbered, with the problem's own lines marked. */
export function snippet(lines, path, first, last = first) {
  if (lines === undefined || first < 1 || first > lines.length) return undefined;
  const end = Math.min(last, first + MAX_SNIPPET_LINES);
  const start = Math.max(1, first - CONTEXT_LINES);
  const shown = lines.slice(start - 1, end + CONTEXT_LINES).map((text, index) => {
    const number = start + index;
    return `${number >= first && number <= end ? ">" : " "} ${String(number).padStart(5)} | ${text}`;
  });
  return fence(shown.join("\n"), extname(path).slice(1).replace(/\W/g, ""));
}

const rank = ({ kind, severity }) => KINDS.indexOf(kind) * 10 - SEVERITIES.indexOf(severity);
const code = (text) => `\`${text.replace(/`|\s+/g, " ").trim()}\``;
const place = ({ where, file, line: number }) => (where ? code(where) : file ? code(`${file}${number ? `:${number}` : ""}`) : "the whole project");
const cell = (problem) => place(problem).replaceAll("|", "\\|");
const count = (number, noun, plural = `${noun}s`) => `${number} ${number === 1 ? noun : plural}`;
const byImportance = (problems) => [...problems].sort((a, b) => rank(a) - rank(b));

/** "3 problems found: vulnerability 1, bug 2." */
function totals(problems) {
  const perKind = KINDS.map((kind) => [kind, problems.filter((problem) => problem.kind === kind).length]).filter(([, total]) => total > 0);
  return `${count(problems.length, "problem")} found: ${perKind.map(([kind, total]) => `${kind.toLowerCase()} ${total}`).join(", ")}.`;
}

const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---|").join("")}`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");

// The sections of a Sonar problem that explain its rule. They're the same for every problem that breaks it.
const RULE_NAME = "The rule it breaks";
const RULE_SECTIONS = [RULE_NAME, "About this rule", "Why it matters", "How to judge it", "How to fix it"];
const isAboutRule = ({ source, rule }, [heading]) => source === "SonarQube Cloud" && Boolean(rule) && RULE_SECTIONS.includes(heading);

/** Each rule with guidance, in the order of the problems, as key -> sections. */
function collectRules(problems) {
  const rules = new Map();
  for (const p of problems) {
    const about = p.sections.filter((section) => isAboutRule(p, section));
    if (about.length > 0 && !rules.has(p.rule)) rules.set(p.rule, about);
  }
  return rules;
}

const ruleHeading = (key) => `Rule ${line(key)}`;
/** The anchor that GitHub and VS Code give a heading. */
const anchor = (heading) => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

function ruleReference({ rule }, rules) {
  if (!rule) return "";
  if (!rules.has(rule)) return `, rule \`${rule}\``;
  const name = rules.get(rule).find(([heading]) => heading === RULE_NAME)?.[1];
  return `, rule [\`${rule}\`](#${anchor(ruleHeading(rule))})${name ? `, ${line(name)}` : ""}`;
}

function rulesSection(rules) {
  if (rules.size === 0) return [];
  const explained = [...rules].flatMap(([key, sections]) => [
    `### ${ruleHeading(key)}`,
    ...sections.flatMap(([heading, body]) => (heading === RULE_NAME ? [`**${body}**`] : [`#### ${heading}`, body]))
  ]);
  return ["## Rules", "What SonarQube Cloud says about each rule that is broken above.", ...explained];
}

/**
 * The full section for one problem. Reports on the base branch also give it an `id` and a `status`. What Sonar says
 * about its rule is only linked, because `rules` are explained once at the end.
 */
function details(p, index, rules) {
  return [
    `### ${index + 1}. ${line(p.title)}`,
    [
      ...(p.status ? [`- **Status:** ${line(p.status)}`] : []),
      `- **Type:** ${p.kind}`,
      `- **Severity:** ${p.severity ?? "not rated"}`,
      `- **Where:** ${place(p)}`,
      `- **Found by:** ${p.source}${ruleReference(p, rules)}`,
      ...(p.proof ? [`- **Proof:** ${line(p.proof)}`] : []),
      ...(p.id ? [`- **Finding:** \`${p.id}\``] : []),
      ...(p.url ? [`- **Link:** ${p.url}`] : [])
    ].join("\n"),
    ...(p.code ? [p.code] : []),
    ...p.sections.filter((section) => !isAboutRule(p, section)).flatMap(([heading, body]) => [`#### ${heading}`, body])
  ];
}

const incompleteWarning = (checks) => `> **This report is incomplete.** ${checks.map(({ name, note }) => `${name}: ${line(note)}`).join(" ")}`;
const whatWasChecked = (checks) => ["## What was checked", checks.map(({ name, note }) => `- **${name}:** ${line(note)}`).join("\n")];

/**
 * The one report on the base branch. `open` and `closed` are problems with an `id` and a `status`. A check that
 * was `skipped` by choice is listed, but doesn't make the report incomplete.
 */
export function renderMainReport({ repository, branch, scannedAt, at, checks, open, closed, cost = [] }) {
  const sorted = byImportance(open);
  const rules = collectRules(sorted);
  const unfinished = checks.filter(({ complete, skipped }) => !complete && !skipped);
  const needsYou = sorted.filter(({ status }) => /^(Needs you|Waiting for your approval)/.test(status)).length;
  const parts = [
    `# Bugs in ${branch}`,
    [`- **Repository:** ${line(repository)}`, `- **Last scan:** ${scannedAt}`, `- **Report written:** ${at}`].join("\n")
  ];
  if (unfinished.length > 0) parts.push(incompleteWarning(unfinished));

  parts.push("## Summary");
  if (sorted.length === 0) {
    parts.push(checks.every(({ complete }) => complete) ? "No open bugs were found." : "The checks that finished found no open bugs.");
  } else {
    parts.push(
      `${totals(sorted)}${needsYou > 0 ? ` ${needsYou} of them need${needsYou === 1 ? "s" : ""} you.` : ""}`,
      [
        "| # | Type | Severity | Problem | Where | Status |",
        "|---|---|---|---|---|---|",
        // The details give the whole status. Here only its first part fits.
        ...sorted.map((p, index) => `| ${index + 1} | ${p.kind} | ${p.severity ?? "not rated"} | ${line(p.title)} | ${cell(p)} | ${line(p.status.split(": ")[0])} |`)
      ].join("\n"),
      "## Details",
      ...sorted.flatMap((problem, index) => details(problem, index, rules))
    );
  }
  if (closed.length > 0) {
    parts.push(
      "## Fixed or no longer found",
      ["| Problem | Where | What happened |", "|---|---|---|", ...byImportance(closed).map((p) => `| ${line(p.title)} | ${cell(p)} | ${line(p.status)} |`)].join("\n")
    );
  }
  parts.push(...cost, ...whatWasChecked(checks), ...rulesSection(rules));
  return `${parts.join("\n\n")}\n`;
}

/**
 * One PR's report. `checks` are `{ name, complete, note }`: a check that didn't finish is called out, so that
 * a short list is never mistaken for a clean PR. `problems` are `{ kind, severity, title, file, line, source,
 * rule, url, code, sections }`, where `sections` are `[heading, markdown]` pairs. `fixes` is Markdown on what the
 * crew did about them.
 */
export function renderReport({ pull, repository, summary, checks, problems, fixes, at }) {
  const sorted = byImportance(problems);
  const rules = collectRules(sorted);
  const incomplete = checks.filter(({ complete }) => !complete);
  const state = pull.merged_at ? "merged" : pull.state;

  const parts = [
    `# Bugs in pull request #${pull.number}: ${line(pull.title)}`,
    [
      `- **Pull request:** ${repository}, ${pull.html_url}`,
      `- **Author:** ${line(pull.user?.login ?? "unknown")}`,
      `- **Branches:** \`${pull.head.ref}\` into \`${pull.base.ref}\``,
      `- **State:** ${state}`,
      `- **Commit checked:** \`${pull.head.sha}\``,
      `- **Report written:** ${at}`
    ].join("\n")
  ];
  if (incomplete.length > 0) parts.push(incompleteWarning(incomplete));
  if (fixes) parts.push("## Pull request with the fixes", fixes);
  if (summary) parts.push("## What the pull request does", prose(summary));

  parts.push("## Summary");
  if (sorted.length === 0) {
    parts.push(incomplete.length > 0 ? "Nothing was found by the checks that finished." : "No bugs were found.");
  } else {
    parts.push(
      totals(sorted),
      [
        "| # | Type | Severity | Problem | Where | Found by |",
        "|---|---|---|---|---|---|",
        ...sorted.map((p, index) => `| ${index + 1} | ${p.kind} | ${p.severity ?? "not rated"} | ${line(p.title)} | ${cell(p)} | ${p.source} |`)
      ].join("\n"),
      "## Details",
      ...sorted.flatMap((problem, index) => details(problem, index, rules))
    );
  }
  parts.push(...whatWasChecked(checks), ...rulesSection(rules));
  return `${parts.join("\n\n")}\n`;
}

export { byImportance, cell, count, line, place, prose, table, whatWasChecked };
