import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { benchmark } = await load<typeof Solution>("index");

// EXAMPLE replies: fake models, not measurements.
const cases = [
  { prompt: "Capital of France?", expect: "Paris" },
  { prompt: "2 + 2?", expect: " 4 " },
];
const script: Record<string, Record<string, string>> = {
  "m:big": {
    "Capital of France?": "It is PARIS.",
    "2 + 2?": "The answer is 4.",
  },
  "m:small": { "Capital of France?": "Lyon, I think.", "2 + 2?": "4" },
};
const fake = (log: string[] = []) =>
  vi.fn(async (tag: string, prompt: string) => {
    log.push(`${tag}|${prompt}`);
    const fast = tag === "m:small";
    return {
      text: script[tag][prompt],
      evalCount: 10,
      evalDurationNs: fast ? 100_000_000 : 250_000_000,
    };
  });

it("scores accuracy case-insensitively and speed from the totals", async () => {
  const rows = await benchmark(["m:big", "m:small"], cases, fake());
  expect(rows).toEqual([
    { tag: "m:big", accuracy: 1, tokensPerSecond: 40 },
    { tag: "m:small", accuracy: 0.5, tokensPerSecond: 100 },
  ]);
});
it("weights speed by tokens, not by the mean of per-reply speeds", async () => {
  const chat = vi.fn(async (_tag: string, prompt: string) =>
    prompt === "a"
      ? { text: "x", evalCount: 10, evalDurationNs: 1_000_000_000 }
      : { text: "x", evalCount: 90, evalDurationNs: 1_000_000_000 },
  );
  const rows = await benchmark(
    ["t"],
    [
      { prompt: "a", expect: "x" },
      { prompt: "b", expect: "x" },
    ],
    chat,
  );
  expect(rows[0].tokensPerSecond).toBe(50);
});
it("calls one tag and one case at a time, in order", async () => {
  const log: string[] = [];
  let busy = false;
  const chat = vi.fn(async (tag: string, prompt: string) => {
    expect(busy).toBe(false);
    busy = true;
    await Promise.resolve();
    busy = false;
    log.push(`${tag}|${prompt}`);
    return { text: "Paris 4", evalCount: 1, evalDurationNs: 1 };
  });
  await benchmark(["m:small", "m:big"], cases, chat);
  expect(log).toEqual([
    "m:small|Capital of France?",
    "m:small|2 + 2?",
    "m:big|Capital of France?",
    "m:big|2 + 2?",
  ]);
});
it("validates its input before any call", async () => {
  const chat = fake();
  await expect(benchmark([], cases, chat)).rejects.toThrow(Error);
  await expect(benchmark(["a", "a"], cases, chat)).rejects.toThrow(Error);
  await expect(benchmark(["a", " "], cases, chat)).rejects.toThrow(Error);
  await expect(benchmark(["a"], [], chat)).rejects.toThrow(Error);
  await expect(
    benchmark(["a"], [{ prompt: "", expect: "x" }], chat),
  ).rejects.toThrow(Error);
  await expect(
    benchmark(["a"], [{ prompt: "p", expect: "  " }], chat),
  ).rejects.toThrow(Error);
  expect(chat).not.toHaveBeenCalled();
});
it("rejects unusable timing data and names the tag", async () => {
  for (const bad of [
    { text: "Paris", evalCount: -1, evalDurationNs: 5 },
    { text: "Paris", evalCount: 1.5, evalDurationNs: 5 },
    { text: "Paris", evalCount: 1, evalDurationNs: 0 },
    { text: "Paris", evalCount: 1, evalDurationNs: Number.NaN },
    { text: "Paris", evalCount: 1, evalDurationNs: Number.POSITIVE_INFINITY },
  ]) {
    await expect(
      benchmark(["tag-x"], [cases[0]], async () => bad),
    ).rejects.toThrow(/tag-x/);
  }
});
it("stops at the first failure and lets the error through", async () => {
  const failure = new Error("model not pulled");
  const chat = vi.fn(async (tag: string) => {
    if (tag === "b") throw failure;
    return { text: "Paris 4", evalCount: 1, evalDurationNs: 1 };
  });
  await expect(benchmark(["a", "b", "c"], cases, chat)).rejects.toBe(failure);
  expect(chat.mock.calls.map((c) => c[0])).toEqual(["a", "a", "b"]);
});
