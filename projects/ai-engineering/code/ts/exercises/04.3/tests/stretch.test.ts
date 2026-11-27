import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { causalSelfAttention, trainBpe, PATTERN } =
  await load<typeof Solution>("index");

const identity = [
  [1, 0],
  [0, 1],
];
const x = [
  [1, 0],
  [0, 1],
  [1, 1],
  [2, -1],
];

describe("part A: causal self-attention", () => {
  it("causal attention masks future positions and rows sum to one", () => {
    const { weights } = causalSelfAttention(x, identity, identity, identity);
    expect(weights).toHaveLength(4);
    for (let i = 0; i < weights.length; i++) {
      for (let j = i + 1; j < weights.length; j++) {
        expect(weights[i]?.[j]).toBe(0);
      }
      const sum = (weights[i] ?? []).reduce((a, b) => a + b, 0);
      expect(Math.abs(sum - 1)).toBeLessThanOrEqual(1e-9);
    }
    expect(weights[0]?.[0]).toBe(1);
  });

  it("scales scores by the square root of the head size", () => {
    const { weights, output } = causalSelfAttention(
      x,
      identity,
      identity,
      identity,
    );
    // Row 1: scores q1·k0 = 0 and q1·k1 = 1, divided by sqrt(2).
    const e = Math.exp(1 / Math.SQRT2);
    expect(weights[1]?.[0]).toBeCloseTo(1 / (1 + e), 12);
    expect(weights[1]?.[1]).toBeCloseTo(e / (1 + e), 12);
    // The output is the weighted average of the value rows.
    expect(output[1]?.[0]).toBeCloseTo(1 / (1 + e), 12);
    expect(output[1]?.[1]).toBeCloseTo(e / (1 + e), 12);
    expect(output[0]).toEqual([1, 0]);
  });

  it("divides by sqrt(head), not sqrt(model), when they differ", () => {
    // model 4, head 1: q = k = [1] then [2], so row 1 scores are 2 and 4.
    const wide = [
      [1, 0, 0, 0],
      [2, 0, 0, 0],
    ];
    const proj = [[1], [0], [0], [0]];
    const one = causalSelfAttention(wide, proj, proj, proj);
    expect(one.weights[1]?.[0]).toBeCloseTo(1 / (1 + Math.exp(2)), 12);
    expect(one.weights[1]?.[1]).toBeCloseTo(
      Math.exp(2) / (1 + Math.exp(2)),
      12,
    );
    // Values are [1] then [2], so the output is 1 * w0 + 2 * w1.
    expect(one.output[1]?.[0]).toBeCloseTo(
      (1 + 2 * Math.exp(2)) / (1 + Math.exp(2)),
      12,
    );
    // model 3, head 2: q = k = [0, 2] against k0 = [1, 0] and k1 = [0, 2], so the
    // scores are 0 and 4, divided by sqrt(2).
    const mid = [
      [1, 0, 0],
      [0, 2, 0],
    ];
    const pair = [
      [1, 0],
      [0, 1],
      [0, 0],
    ];
    const two = causalSelfAttention(mid, pair, pair, pair);
    const e = Math.exp(4 / Math.SQRT2);
    expect(two.weights[1]?.[1]).toBeCloseTo(e / (1 + e), 12);
  });

  it("projects with rectangular weights and stays finite for large scores", () => {
    const wq = [[1], [0]];
    const wk = [[1], [0]];
    const wv = [
      [1, 2, 3],
      [0, 0, 1],
    ];
    const big = [
      [1000, 0],
      [1000, 1],
    ];
    const { weights, output } = causalSelfAttention(big, wq, wk, wv);
    expect(output.map((row) => row.length)).toEqual([3, 3]);
    expect(weights.flat().every(Number.isFinite)).toBe(true);
    expect(output.flat().every(Number.isFinite)).toBe(true);
  });

  it("rejects empty, ragged, non-finite and mismatched inputs", () => {
    expect(() => causalSelfAttention([], identity, identity, identity)).toThrow(
      Error,
    );
    expect(() =>
      causalSelfAttention([[1, 0], [1]], identity, identity, identity),
    ).toThrow(Error);
    expect(() =>
      causalSelfAttention([[Number.NaN, 0]], identity, identity, identity),
    ).toThrow(Error);
    expect(() =>
      causalSelfAttention([[1, 0, 0]], identity, identity, identity),
    ).toThrow(Error);
    expect(() =>
      causalSelfAttention(x, identity, [[1], [0]], identity),
    ).toThrow(Error);
  });
});

describe("part B: train a tiny BPE tokenizer", () => {
  it("merges the most frequent pair first and stops below a count of two", () => {
    expect(trainBpe("abab ab", PATTERN, 5)).toEqual([[97, 98]]);
    expect(trainBpe("aaaa", PATTERN, 5)).toEqual([[97, 97]]);
  });

  it("counts pairs within a chunk only, never across two chunks", () => {
    // Chunks: "ab", ",", "ab", ",", "ab". Only (97, 98) occurs inside a chunk; across
    // chunks the merged "ab" and "," would also pair up.
    expect(trainBpe("ab,ab,ab", PATTERN, 5)).toEqual([[97, 98]]);
    // Chunks "ab", " ab", " ab": the pair (32, 256) forms inside the second chunk.
    expect(trainBpe("ab ab ab", PATTERN, 5)).toEqual([
      [97, 98],
      [32, 256],
    ]);
  });

  it("breaks ties by the smallest left id, then the smallest right id", () => {
    expect(trainBpe("abcd abcd", PATTERN, 10)).toEqual([
      [97, 98],
      [99, 100],
      [256, 257],
    ]);
  });

  it("stops at the requested number of merges", () => {
    expect(trainBpe("abcd abcd", PATTERN, 2)).toEqual([
      [97, 98],
      [99, 100],
    ]);
    expect(trainBpe("abcd abcd", PATTERN, 0)).toEqual([]);
    expect(trainBpe("", PATTERN, 3)).toEqual([]);
  });

  it("works on UTF-8 bytes, so CJK and emoji text trains too", () => {
    const merges = trainBpe("日本 日本", PATTERN, 10);
    expect(merges.length).toBeGreaterThan(0);
    expect(merges[0]?.every((id) => id >= 0 && id < 256)).toBe(true);
  });

  it("rejects an invalid merge count", () => {
    for (const bad of [-1, 1.5, Number.NaN]) {
      expect(() => trainBpe("ab ab", PATTERN, bad)).toThrow(Error);
    }
  });
});
