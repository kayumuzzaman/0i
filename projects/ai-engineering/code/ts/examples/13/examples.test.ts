import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

for (const name of ["search", "hnsw"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/13/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/13/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the search example names the shared layer and the pgvector SQL", () => {
  const out = run(["examples/13/search.ts"]);
  // The numbers come from the shared retrieval layer, not from a private copy.
  expect(out).toContain("shared/retrieval");
  // The corpus the shared layer ships: 40 documents.
  expect(out).toContain("Documents in the corpus: 40");
  // The pgvector schema and the query it searches with.
  expect(out).toContain("CREATE EXTENSION IF NOT EXISTS vector;");
  expect(out).toContain("USING hnsw (embedding vector_cosine_ops)");
  expect(out).toContain("ORDER BY embedding <=> $1::vector");
  // The filter runs before the ranking is built.
  expect(out).toContain("Documents kept for the reader");
});

test("the HNSW example walks the layers from the top down", () => {
  const out = run(["examples/13/hnsw.ts"]);
  expect(out).toContain("shared/retrieval");
  // The walk is reported layer by layer, from the top down.
  expect(out).toMatch(/Layer [0-9]+/);
  const layers = [...out.matchAll(/^\s*Layer (\d+):/gm)].map((match) =>
    Number(match[1]),
  );
  expect(layers.length).toBeGreaterThan(1);
  for (let i = 1; i < layers.length; i += 1) {
    expect(layers[i]).toBeLessThan(layers[i - 1]);
  }
  // The visited set is reported, and the HNSW search agrees with the exact one.
  expect(out).toContain("visited");
  expect(out).toContain("The HNSW search and the exact search agree");
});
