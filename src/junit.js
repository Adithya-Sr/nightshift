const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decode(text) {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, hex, dec, name) =>
    name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))
  );
}

function attributes(source) {
  return Object.fromEntries([...source.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, name, a, b]) => [name, decode(a ?? b)]));
}

/** Reads a JUnit XML report into [{ suite, name, classname, file, outcome, message }]. */
export function parseJUnit(xml) {
  const tests = [];
  const suites = [];
  let current;
  const finish = () => {
    tests.push(current);
    current = undefined;
  };
  for (const [, closing, tag, attributeSource, selfClosing] of xml.matchAll(TOKEN)) {
    if (tag === "testsuite") {
      if (closing) suites.pop();
      else if (!selfClosing) suites.push(attributes(attributeSource).name ?? "");
    } else if (tag === "testcase") {
      if (closing) {
        if (current) finish();
        continue;
      }
      const { name = "", classname = "", file = "" } = attributes(attributeSource);
      current = { suite: suites.filter(Boolean).join(" > "), name, classname, file, outcome: "passed", message: "" };
      if (selfClosing) finish();
    } else if (current && !closing && (tag === "failure" || tag === "error")) {
      current.outcome = "failed";
      current.message ||= attributes(attributeSource).message ?? "";
    } else if (current && !closing && tag === "skipped") {
      current.outcome = "skipped";
    }
  }
  return tests;
}
