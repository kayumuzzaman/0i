/**
 * A deliberately small YAML reader for the GitHub Actions workflow in this lab.
 *
 * The book adds no YAML dependency, so this reads only the subset the workflow
 * uses: block mappings, block lists, `|` literal blocks, plain and quoted
 * scalars, and comments. Every scalar stays a string. Anything else (flow
 * collections, anchors, `>` folding, tabs) throws, so a test can never pass on
 * a silent misreading.
 */
export type Yaml = string | null | Yaml[] | { [key: string]: Yaml };

type Line = { indent: number; text: string; raw: string };

const KEY = /^([A-Za-z0-9_.-]+|"[^"]*"|'[^']*'):(?:\s+|$)/;

function stripComment(text: string): string {
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === "#" && (i === 0 || /\s/.test(text[i - 1] ?? ""))) {
      return text.slice(0, i).trimEnd();
    }
  }
  return text.trimEnd();
}

function scalar(text: string): string | null {
  const t = text.trim();
  if (t === "" || t === "~" || t === "null") return null;
  if (t.startsWith("'")) {
    if (!t.endsWith("'") || t.length < 2) throw new Error(`bad quote: ${t}`);
    return t.slice(1, -1).replaceAll("''", "'");
  }
  if (t.startsWith('"')) {
    if (!t.endsWith('"') || t.length < 2) throw new Error(`bad quote: ${t}`);
    return t.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  if (/^[[{&*!>|%@`]/.test(t)) throw new Error(`unsupported YAML: ${t}`);
  return t;
}

function key(text: string): string {
  return scalar(text) ?? "";
}

export function parseWorkflow(source: string): Yaml {
  if (source.includes("\t")) throw new Error("tabs are not supported");
  const raw = source.replace(/\r\n?/g, "\n").split("\n");
  const lines: Line[] = raw.map((r) => ({
    indent: r.length - r.trimStart().length,
    text: stripComment(r.trim()),
    raw: r,
  }));
  let i = 0;
  const skipBlank = () => {
    while (i < lines.length && lines[i]?.text === "") i++;
  };

  function block(indent: number): Yaml {
    skipBlank();
    const first = lines[i];
    if (!first || first.indent < indent) return null;
    return first.text === "-" || first.text.startsWith("- ")
      ? list(first.indent)
      : mapping(first.indent);
  }

  function value(rest: string, indent: number): Yaml {
    if (rest === "|" || rest === "|-") return literal(indent);
    if (rest === "") {
      skipBlank();
      const next = lines[i];
      return next && next.indent > indent ? block(next.indent) : null;
    }
    return scalar(rest);
  }

  function literal(indent: number): string {
    const body: string[] = [];
    let base = -1;
    while (i < lines.length) {
      const line = lines[i] as Line;
      if (line.raw.trim() !== "" && line.indent <= indent) break;
      if (line.raw.trim() !== "" && base < 0) base = line.indent;
      body.push(line.raw);
      i++;
    }
    while (body.length && body[body.length - 1]?.trim() === "") body.pop();
    return `${body.map((r) => r.slice(Math.max(base, 0))).join("\n")}\n`;
  }

  function mapping(indent: number, firstText?: string): Yaml {
    const out: { [key: string]: Yaml } = {};
    let text = firstText;
    for (;;) {
      if (text === undefined) {
        skipBlank();
        const line = lines[i];
        if (!line || line.indent !== indent || line.text.startsWith("- "))
          break;
        text = line.text;
        i++;
      }
      const match = KEY.exec(text);
      if (!match?.[1]) throw new Error(`expected "key: value", got: ${text}`);
      const name = key(match[1]);
      if (Object.hasOwn(out, name)) throw new Error(`duplicate key: ${name}`);
      out[name] = value(text.slice(match[0].length).trim(), indent);
      text = undefined;
    }
    return out;
  }

  function list(indent: number): Yaml {
    const out: Yaml[] = [];
    for (;;) {
      skipBlank();
      const line = lines[i];
      if (
        !line ||
        line.indent !== indent ||
        !(line.text === "-" || line.text.startsWith("- "))
      )
        break;
      i++;
      const rest = line.text.slice(1).trim();
      if (rest === "") out.push(block(indent + 1));
      else if (KEY.test(rest)) out.push(mapping(indent + 2, rest));
      else out.push(scalar(rest));
    }
    return out;
  }

  const doc = block(0);
  skipBlank();
  if (i < lines.length)
    throw new Error(`could not read line ${i + 1}: ${lines[i]?.raw}`);
  return doc;
}
