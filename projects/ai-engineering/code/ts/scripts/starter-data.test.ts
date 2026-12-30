import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A correct solution must be able to pass from the starter.
 *
 * The tests of an exercise, lab or project import the reader's own file. So
 * whatever they read from it that is not the reader's work (recorded replies,
 * sample data, names) has to be in the starter already. A starter that ships
 * it empty fails a correct solution, and nothing tells the reader why.
 *
 * Three checks, on the source, for every folder with a starter, a solution
 * and tests:
 *
 * 1. every name the tests take from the loaded module is exported by the
 *    starter's module;
 * 2. every method the tests call that the solution defines is at least named
 *    in the starter;
 * 3. data the starter shares with the solution is the same, unless it is the
 *    reader's work.
 *
 * The Python twin is code/py/tests/test_starter_data.py.
 */

const TS_ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Data the reader is asked to write or change, so the starter differs on purpose. */
const READERS_WORK = new Set(["exercises/03.1 WEIGHTS"]);

function sources(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .sort();
}

const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");

const targets = ["exercises", "labs", "projects"].flatMap((base) =>
  readdirSync(join(TS_ROOT, base))
    .sort()
    .map((name) => `${base}/${name}`)
    .filter((id) =>
      ["starter", "solution", "tests"].every((part) =>
        existsSync(join(TS_ROOT, id, part)),
      ),
    ),
);

/** Every name a module exports, re-exports included. */
function exportsOf(source: string): Set<string> {
  const names = new Set<string>();
  for (const m of source.matchAll(
    /^export (?:declare )?(?:abstract )?(?:async )?(?:const|let|function\*?|class|type|interface|enum) (\w+)/gm,
  ))
    names.add(m[1] ?? "");
  for (const m of source.matchAll(/^export (?:type )?\{([^}]*)\}/gm))
    for (const part of (m[1] ?? "").split(",")) {
      const name = part
        .trim()
        .replace(/^type /, "")
        .split(" as ")
        .pop();
      if (name) names.add(name.trim());
    }
  return names;
}

/** The keys of a destructuring pattern: "a, b: c" gives a and b. */
function namesIn(pattern: string): string[] {
  return pattern
    .split(",")
    .map((part) => part.split(":")[0]?.trim() ?? "")
    .filter(Boolean);
}

/** The value names the tests take from each module they `load`. */
function namesTaken(tests: string): Array<[string, string]> {
  const taken: Array<[string, string]> = [];
  for (const m of tests.matchAll(
    /const (\{[^}]*\}|\w+)\s*=\s*(?:\(\s*)?await load(?:<[^;]*?>)?\(\s*"(\w+)",?\s*\)/g,
  )) {
    const [, target = "", module = ""] = m;
    if (target.startsWith("{")) {
      for (const name of namesIn(target.slice(1, -1)))
        taken.push([module, name]);
    } else {
      const uses = [
        // mod.name, mod?.name and mod on one line with .name on the next, but not "./mod.ts".
        ...tests.matchAll(
          new RegExp(`(?<![\\w./])${target}\\s*\\??\\.(\\w+)`, "g"),
        ),
      ].map((use) => use[1] ?? "");
      // const { name, other } = mod;
      for (const use of tests.matchAll(
        new RegExp(`(?:const|let) \\{([^}]*)\\}\\s*=\\s*${target};`, "g"),
      ))
        uses.push(...namesIn(use[1] ?? ""));
      for (const name of uses) taken.push([module, name]);
    }
  }
  return taken;
}

/** Top-level UPPER_CASE or recorded values, with their text on one line. */
function dataOf(source: string): Map<string, string> {
  const found = new Map<string, string>();
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i]?.match(
      /^(?:export )?const ([A-Z][A-Z0-9_]*|\w*[rR]ecord(?:ed|ings)\w*)\b/,
    );
    if (!m) continue;
    let end = i;
    // A statement ends at a line that closes with ";" and is not followed by its own continuation.
    while (
      end + 1 < lines.length &&
      !(
        /;\s*$/.test(lines[end] ?? "") &&
        !/^[ \t}\])]/.test(lines[end + 1] ?? "")
      )
    )
      end += 1;
    const text = lines.slice(i, end + 1).join(" ");
    found.set(m[1] ?? "", text.replace(/^export /, "").replace(/\s+/g, " "));
  }
  return found;
}

/** Public methods, by the way both starters and solutions indent them. */
function methodsOf(source: string): Set<string> {
  const names = new Set<string>();
  for (const m of source.matchAll(
    /^ {2}(?:public )?(?:static )?(?:async )?(?!private|protected|constructor|if|for|while|switch|return)(\w+)(?:<[^>]*>)?\(/gm,
  ))
    names.add(m[1] ?? "");
  return names;
}

describe.each(targets)("%s", (id) => {
  const folder = join(TS_ROOT, id);
  const tests = sources(join(folder, "tests"))
    .map((file) => read(folder, "tests", file))
    .join("\n");

  it("gives every name the tests read", () => {
    const missing = namesTaken(tests)
      .filter(([module]) => existsSync(join(folder, "starter", `${module}.ts`)))
      .filter(
        ([module, name]) =>
          !exportsOf(read(folder, "starter", `${module}.ts`)).has(name),
      )
      .map(([module, name]) => `${module}.ts: ${name}`);
    expect([...new Set(missing)]).toEqual([]);
  });

  it("names every method the tests call", () => {
    const starter = sources(join(folder, "starter"))
      .map((file) => read(folder, "starter", file))
      .join("\n");
    const methods = new Set(
      sources(join(folder, "solution")).flatMap((file) => [
        ...methodsOf(read(folder, "solution", file)),
      ]),
    );
    const called = new Set(
      [...tests.matchAll(/\.(\w+)\(/g)].map((m) => m[1] ?? ""),
    );
    const missing = [...methods].filter(
      (name) => called.has(name) && !new RegExp(`\\b${name}\\b`).test(starter),
    );
    expect(missing).toEqual([]);
  });

  it("gives the solution's recordings and sample data", () => {
    const different: string[] = [];
    for (const file of sources(join(folder, "solution"))) {
      if (!existsSync(join(folder, "starter", file))) continue;
      const given = dataOf(read(folder, "starter", file));
      for (const [name, value] of dataOf(read(folder, "solution", file)))
        if (
          given.has(name) &&
          given.get(name) !== value &&
          !READERS_WORK.has(`${id} ${name}`)
        )
          different.push(`${file}: ${name}`);
    }
    expect(different).toEqual([]);
  });
});
