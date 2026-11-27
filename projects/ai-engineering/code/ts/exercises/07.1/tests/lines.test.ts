import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { bufferLines, printStream } = await load<typeof Solution>("index");

async function* from(pieces: string[]): AsyncIterable<string> {
  yield* pieces;
}

async function lines(pieces: string[]): Promise<string[]> {
  const out: string[] = [];
  for await (const line of bufferLines(from(pieces))) out.push(line);
  return out;
}

it("joins pieces into whole lines and flushes the rest at the end", async () => {
  expect(await lines(["Hel", "lo\nWor", "ld\n", "!"])).toEqual([
    "Hello\n",
    "World\n",
    "!",
  ]);
});

it("splits a piece that holds several lines, keeping blank lines", async () => {
  expect(await lines(["a\nb\n\nc"])).toEqual(["a\n", "b\n", "\n", "c"]);
});

it("never yields an empty string", async () => {
  expect(await lines([])).toEqual([]);
  expect(await lines(["", "x\n", ""])).toEqual(["x\n"]);
  expect(await lines(["", ""])).toEqual([]);
});

it("keeps every character, including a trailing newline", async () => {
  const pieces = ["Pin", "ning a model\nID keeps", " behaviour\n"];
  const out = await lines(pieces);
  expect(out.join("")).toBe(pieces.join(""));
  expect(out).toEqual(["Pinning a model\n", "ID keeps behaviour\n"]);
});

it("printStream writes whole lines through the buffer", async () => {
  const written: string[] = [];
  await printStream(from(["one", " two\nthr", "ee"]), (t) => written.push(t));
  expect(written).toEqual(["one two\n", "three"]);
});
