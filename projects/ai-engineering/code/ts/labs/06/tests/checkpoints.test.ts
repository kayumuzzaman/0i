import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type { Call, Reply } from "../recorded.ts";
import { PRICES, PROMPT, PROVENANCE, recordedCall } from "../recorded.ts";
import type * as Solution from "../solution/index.ts";

const { compare, table } = await load<typeof Solution>("index");

const reply = (over: Partial<Reply> = {}): Reply => ({
  text: "billing",
  inputTokens: 1000,
  outputTokens: 10,
  latencyMs: 100,
  stopReason: "stop",
  ...over,
});
const prices = {
  a: { priceIn: 1, priceOut: 10 },
  b: { priceIn: 2, priceOut: 4 },
  c: { priceIn: 0.5, priceOut: 1 },
};

it("checkpoint 1: one row per model in the order given, with cost from its own in and out prices", async () => {
  // b answers first and a last, so an implementation that appends as calls finish gets the order wrong
  const delays: Record<string, number> = { a: 30, b: 0, c: 15 };
  const call: Call = async (id) => {
    await new Promise((r) => setTimeout(r, delays[id]));
    return reply({
      text: `  answer\n  from ${id} `,
      inputTokens: 1_000_000,
      outputTokens: 500_000,
    });
  };
  const rows = await compare("p", ["a", "b", "c"], call, prices);
  expect(rows.map((r) => r.model)).toEqual(["a", "b", "c"]);
  expect(rows.map((r) => r.ok)).toEqual([true, true, true]);
  expect(rows[0].costUsd).toBeCloseTo(1 + 5, 10); // 1M in at $1 + 0.5M out at $10
  expect(rows[1].costUsd).toBeCloseTo(2 + 2, 10);
  expect(rows[0].text).toBe("answer from a"); // trimmed, inner whitespace collapsed
  expect(rows[0]).toMatchObject({
    inputTokens: 1_000_000,
    outputTokens: 500_000,
    latencyMs: 100,
    stopReason: "stop",
    error: null,
  });
});
it("checkpoint 2: a failing call becomes an error row and the others still run", async () => {
  const call: Call = async (id) => {
    if (id === "b") throw new Error("HTTP 429: slow down");
    return reply();
  };
  const rows = await compare("p", ["a", "b", "c"], call, prices);
  expect(rows.map((r) => r.ok)).toEqual([true, false, true]);
  expect(rows[1]).toEqual({
    model: "b",
    ok: false,
    text: "",
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 0,
    stopReason: "error",
    costUsd: null,
    error: "HTTP 429: slow down",
  });
});
it("checkpoint 2: a missing price is unknown cost, not zero; bad input is rejected", async () => {
  const rows = await compare("p", ["a", "zzz"], async () => reply(), prices);
  expect(rows[1]).toMatchObject({ ok: true, costUsd: null });
  expect(rows[0].costUsd).not.toBeNull();
  await expect(compare("p", [], async () => reply(), prices)).rejects.toThrow(
    Error,
  );
  await expect(
    compare("p", ["a", "a"], async () => reply(), prices),
  ).rejects.toThrow(Error);
  const thrown: Call = async () => {
    throw "not an Error object";
  };
  expect((await compare("p", ["a"], thrown, prices))[0].error).toBe(
    "not an Error object",
  );
});
it("checkpoint 3: the table is cheapest first, unpriced next, failures last, with fixed cells", async () => {
  const call: Call = async (id) => {
    if (id === "c") throw new Error("boom");
    const long = "x".repeat(40);
    return id === "a"
      ? reply({
          text: long,
          inputTokens: 2_000_000,
          outputTokens: 0,
          latencyMs: 1234,
        })
      : reply({
          text: "ok",
          inputTokens: id === "b" ? 500_000 : 1_000_000,
          outputTokens: 0,
          latencyMs: 5,
        });
  };
  const rows = await compare("p", ["a", "c", "b", "unpriced"], call, {
    ...prices,
  });
  expect(table(rows)).toEqual([
    ["model", "status", "latency ms", "tokens in/out", "cost USD", "answer"],
    ["b", "ok", "5", "500000/0", "1.000000", "ok"],
    ["a", "ok", "1234", "2000000/0", "2.000000", `${"x".repeat(30)}…`],
    ["unpriced", "ok", "5", "1000000/0", "n/a", "ok"],
    ["c", "error: boom", "-", "-", "n/a", "-"],
  ]);
});
it("works with recordings only: no network, ambient keys ignored, the failing recording is a row", async () => {
  const net = vi.fn(async () => {
    throw new Error("network forbidden");
  });
  vi.stubGlobal("fetch", net);
  vi.stubEnv("OPENAI_API_KEY", "unused");
  vi.stubEnv("ANTHROPIC_API_KEY", "unused");
  try {
    const ids = [
      "example-small",
      "example-medium",
      "example-large",
      "example-flaky",
    ];
    const rows = await compare(PROMPT, ids, recordedCall, PRICES);
    expect(PROVENANCE).toContain("not model output");
    expect(rows.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect(rows[3].error).toBe("HTTP 429: rate limit reached");
    expect(rows[0].text).toBe("billing");
    expect(rows[0].costUsd).toBeCloseTo(0.000121, 9);
    expect(rows[2].costUsd).toBeCloseTo(0.006775, 9);
    expect(table(rows).map((r) => r[0])).toEqual([
      "model",
      "example-small",
      "example-medium",
      "example-large",
      "example-flaky",
    ]);
    expect(net).not.toHaveBeenCalled();
    await expect(
      recordedCall("example-small", "another prompt"),
    ).rejects.toThrow("no recording");
    await expect(recordedCall("gpt-anything", PROMPT)).rejects.toThrow(
      "no recording",
    );
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
