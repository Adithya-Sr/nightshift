import { htmlToMarkdown, prose, snippet } from "./markdown.js";
import { highestSeverity } from "./risk.js";

// Turns what each source found into the problems that reports show:
// { kind, severity, title, file, line, lastLine, source, rule, url, code, sections }.

const ISSUE_KINDS = { VULNERABILITY: "Vulnerability", SECURITY_HOTSPOT: "Security hotspot", BUG: "Bug", CODE_SMELL: "Code smell" };
const SECTION_TITLES = { introduction: "About this rule", root_cause: "Why it matters", assess_the_problem: "How to judge it", how_to_fix: "How to fix it" };

/** A Sonar component is "<project key>:<path>". The project itself has no path. */
export const pathOf = (component) => (component.includes(":") ? component.slice(component.lastIndexOf(":") + 1) : undefined);

const place = (component, textRange) => (component && textRange ? `\`${pathOf(component)}:${textRange.startLine}\`: ` : "");

export function issueProblem(found, rule, url) {
  // Sonar's API doesn't promise a message.
  const issue = { ...found, message: found.message ?? rule?.name ?? `Breaks rule ${found.rule}` };
  return {
    kind: ISSUE_KINDS[issue.type] ?? "Bug",
    severity: highestSeverity(issue),
    title: issue.message,
    file: pathOf(issue.component),
    line: issue.line,
    lastLine: issue.textRange?.endLine,
    source: "SonarQube Cloud",
    rule: issue.rule,
    url,
    sections: issueSections(issue, rule)
  };
}

export function hotspotProblem(hotspot, url) {
  return {
    kind: "Security hotspot",
    severity: highestSeverity({ impacts: [{ severity: hotspot.vulnerabilityProbability }] }),
    title: hotspot.message,
    file: pathOf(hotspot.component),
    line: hotspot.line,
    lastLine: hotspot.textRange?.endLine,
    source: "SonarQube Cloud",
    rule: hotspot.ruleKey ?? hotspot.rule?.key,
    url,
    sections: [
      ["What's wrong", "Sonar can't tell whether this code is safe. A person has to decide."],
      ["Why it matters", hotspot.rule?.riskDescription],
      ["How to judge it", hotspot.rule?.vulnerabilityDescription],
      ["How to fix it", hotspot.rule?.fixRecommendations]
    ]
      .filter(([, body]) => body)
      .map(([heading, body]) => [heading, htmlToMarkdown(body)])
  };
}

export function reviewProblem({ kind, severity, title, file, line, problem, trigger, impact, fix }) {
  return {
    kind,
    severity,
    title,
    file,
    line,
    source: "Tirion",
    sections: [["What's wrong", problem], ["When it happens", trigger], ["Why it matters", impact], ["How to fix it", fix]].map(([heading, body]) => [heading, prose(body)])
  };
}

/** Adds the code around each problem, as it is in commit `sha`. */
export async function addCode(git, sha, problems) {
  const files = new Map();
  for (const problem of problems) {
    if (!problem.file || !problem.line) continue;
    if (!files.has(problem.file)) files.set(problem.file, await git.readLines(sha, problem.file));
    problem.code = snippet(files.get(problem.file), problem.file, problem.line, problem.lastLine);
  }
}

function issueSections(issue, rule) {
  const sections = [["What's wrong", prose(issue.message)]];
  const steps = (issue.flows ?? []).flatMap(({ locations }) => locations ?? []).filter(({ msg }) => msg);
  if (steps.length > 0) {
    sections.push(["How it happens", steps.slice(0, 20).map(({ component, textRange, msg }) => `- ${place(component, textRange)}${prose(msg)}`).join("\n")]);
  }
  if (rule?.name) sections.push(["The rule it breaks", prose(rule.name)]);
  // A rule can repeat a section for each framework. The first is enough to understand the problem.
  const seen = new Set();
  for (const { key, content } of rule?.descriptionSections ?? []) {
    if (!SECTION_TITLES[key] || seen.has(key)) continue;
    seen.add(key);
    sections.push([SECTION_TITLES[key], htmlToMarkdown(content)]);
  }
  if (seen.size === 0 && rule?.htmlDesc) sections.push(["About this rule", htmlToMarkdown(rule.htmlDesc)]);
  return sections;
}
