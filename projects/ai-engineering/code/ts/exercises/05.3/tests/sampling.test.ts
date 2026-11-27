import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { softmax, distribution, draw } = await load<typeof Solution>("index");

it("normalizes without overflow and is invariant to adding a constant", () => {
  const expected = [
    0.6652409557748218, 0.24472847105479764, 0.09003057317038046,
  ];
  for (const scores of [
    [2, 1, 0],
    [10002, 10001, 10000],
    [-9998, -9999, -10000],
  ]) {
    softmax(scores).forEach((p, i) => {
      expect(p).toBeCloseTo(expected[i], 12);
    });
  }
  expect(softmax([1e300, 1e300], 1e-200)).toEqual([0.5, 0.5]);
});
it("zero is greedy and higher temperatures flatten unequal scores", () => {
  expect(softmax([1, 3, 3], 0)).toEqual([0, 1, 0]);
  expect(softmax([2, 1, 0], 2)[0]).toBeLessThan(softmax([2, 1, 0], 0.5)[0]);
});
it("keeps the nucleus crossing token and original indices", () => {
  const scores = [Math.log(0.1), Math.log(0.6), Math.log(0.3)];
  const result = distribution(scores, 1, 0, 0.8);
  expect(result[0]).toBe(0);
  expect(result[1]).toBeCloseTo(2 / 3, 12);
  expect(result[2]).toBeCloseTo(1 / 3, 12);
  expect(distribution(scores, 1, 0, 0.01)).toEqual([0, 1, 0]);
});
it("renormalizes after top-k before nucleus and breaks ties stably", () => {
  const scores = [Math.log(0.4), Math.log(0.35), Math.log(0.25)];
  expect(distribution(scores, 1, 2, 0.5)).toEqual([1, 0, 0]);
  expect(distribution([0, 0, 0], 1, 2, 1)).toEqual([0.5, 0.5, 0]);
  expect(distribution([0, 0], 1, 99, 1)).toEqual([0.5, 0.5]);
});
it("uses half-open CDF intervals, including zero-mass tokens", () => {
  expect(draw([0, 0.25, 0.75, 0], 0)).toBe(1);
  expect(draw([0, 0.25, 0.75, 0], 0.25)).toBe(2);
  expect(draw([0, 0.25, 0.75, 0], 0.999999)).toBe(2);
  const counts = [0, 0];
  for (let i = 0; i < 100; i++) counts[draw([0.25, 0.75], (i + 0.5) / 100)]++;
  expect(counts).toEqual([25, 75]);
});
it("rejects invalid domains without mutating inputs", () => {
  for (const scores of [[], [NaN], [Infinity]])
    expect(() => softmax(scores)).toThrow(Error);
  for (const t of [-1, NaN, Infinity])
    expect(() => softmax([1], t)).toThrow(Error);
  for (const k of [-1, 1.5])
    expect(() => distribution([1], 1, k, 1)).toThrow(Error);
  for (const p of [0, -1, 1.1, NaN])
    expect(() => distribution([1], 1, 0, p)).toThrow(Error);
  for (const u of [-1, 1, NaN]) expect(() => draw([1], u)).toThrow(Error);
  for (const ps of [[], [0.2], [-1, 2], [NaN]])
    expect(() => draw(ps, 0.5)).toThrow(Error);
  const scores = [1, 3, 2];
  distribution(scores, 1, 2, 0.9);
  expect(scores).toEqual([1, 3, 2]);
});
