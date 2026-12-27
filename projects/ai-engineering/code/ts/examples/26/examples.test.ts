import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { align, chunkForSpeech, truncateAt } from "./speaking.ts";
import { detect, synthesise } from "./vad.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

for (const name of ["vad", "speaking"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/26/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/26/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("a short hang-over splits a turn at a breath; a long one does not", () => {
  const samples = synthesise();
  expect(
    detect(samples, {
      startDb: -35,
      stopDb: -40,
      hangoverMs: 200,
      minSpeechMs: 120,
    }),
  ).toHaveLength(2);
  expect(
    detect(samples, {
      startDb: -35,
      stopDb: -40,
      hangoverMs: 600,
      minSpeechMs: 120,
    }),
  ).toHaveLength(1);
});

test("a barge-in keeps only the words that finished playing", () => {
  const words = align("One two three.");
  expect(truncateAt(words, words[1].endMs).heardText).toBe("One two");
  expect(chunkForSpeech(["Hi there. More", " words follow"])).toEqual([
    "Hi there.",
    "More words follow",
  ]);
});
