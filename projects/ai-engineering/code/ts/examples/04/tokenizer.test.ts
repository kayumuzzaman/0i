import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { countTokens, decode, encode, loadVocab } from "./tokenizer.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const vocab = loadVocab();

test("count tokens edge cases: empty, emoji, CJK and 100k characters", () => {
  expect(countTokens("", vocab)).toBe(0);
  for (const text of [
    "🦊",
    "👩🏽‍💻",
    "日本語のテキスト",
    "混合 text 和 emoji 🎉",
    "x".repeat(100_000),
  ]) {
    const count = countTokens(text, vocab);
    expect(Number.isSafeInteger(count) && count > 0, text).toBe(true);
  }
  // Byte fallback: an unseen character still encodes, at most one token per UTF-8 byte.
  expect(countTokens("🦊", vocab)).toBeLessThanOrEqual(
    new TextEncoder().encode("🦊").length,
  );
  const long = "Tokens are pieces of text. 日本語 🎉 "
    .repeat(3000)
    .slice(0, 100_000);
  const start = performance.now();
  expect(countTokens(long, vocab)).toBeGreaterThan(0);
  expect(performance.now() - start).toBeLessThan(1000);
});

test("lone surrogates count as U+FFFD, like the browser's TextEncoder", () => {
  expect(countTokens("a\ud800b", vocab)).toBe(countTokens("a\ufffdb", vocab));
});

test("encoding round-trips and merges common words", () => {
  for (const text of [
    "",
    "The tokens",
    "日本語 🦊 and code: x = 42;",
    "a\n\n  b",
  ]) {
    expect(decode(encode(text, vocab), vocab)).toBe(text);
  }
  expect(countTokens(" the", vocab)).toBe(1);
  expect(countTokens(" the the the", vocab)).toBe(3);
  // Without its leading space the same word is two pieces.
  expect(countTokens("the", vocab)).toBe(2);
});

test("rejects a non-string input", () => {
  expect(() => countTokens(null as unknown as string, vocab)).toThrow(
    TypeError,
  );
});

test("the vocabulary is labelled as a teaching tokenizer", () => {
  expect(vocab.provenance.toLowerCase()).toContain("teaching tokenizer");
  expect(vocab.provenance.toLowerCase()).toContain("not any provider");
});

for (const name of ["tokenizer", "attention", "loop"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const output = execFileSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", `examples/04/${name}.ts`],
      { cwd: root, encoding: "utf8", timeout: 20_000 },
    );
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(output).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/04/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the lab report matches its recording and the Python track", () => {
  const output = execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", "labs/04/run.ts", "--solution"],
    { cwd: root, encoding: "utf8", timeout: 20_000 },
  );
  const expected = readFileSync(
    new URL("../../labs/04/run.txt", import.meta.url),
    "utf8",
  );
  expect(output).toBe(expected);
  expect(expected).toBe(
    readFileSync(
      new URL("../../../py/labs/04/run.txt", import.meta.url),
      "utf8",
    ),
  );
});
