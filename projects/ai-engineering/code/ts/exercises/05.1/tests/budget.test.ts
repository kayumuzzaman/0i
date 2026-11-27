import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { budget } = await load<typeof Solution>("index");

it("counts every input component plus both reservations", () => {
  expect(budget(4096, [300, 900, 1400], 1000, 200)).toEqual({
    used: 3800,
    remaining: 296,
    fits: true,
  });
});
it("allows exact fit but keeps a negative deficit", () => {
  expect(budget(100, [60], 30, 10)).toEqual({
    used: 100,
    remaining: 0,
    fits: true,
  });
  expect(budget(100, [61], 30, 10)).toEqual({
    used: 101,
    remaining: -1,
    fits: false,
  });
  expect(budget(100, [], 0, 0).remaining).toBe(100);
});
it("rejects invalid counts and overflowing totals", () => {
  for (const n of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => budget(100, [n], 1, 0)).toThrow(Error);
    expect(() => budget(100, [], n, 0)).toThrow(Error);
    expect(() => budget(100, [], 1, n)).toThrow(Error);
  }
  expect(() => budget(0, [], 0, 0)).toThrow(Error);
  expect(() =>
    budget(Number.MAX_SAFE_INTEGER, [Number.MAX_SAFE_INTEGER], 1, 0),
  ).toThrow(Error);
});
it("does not mutate component counts and responds to changed inputs", () => {
  const parts = [10, 20];
  expect(budget(200, parts, 40, 5).remaining).toBe(125);
  expect(parts).toEqual([10, 20]);
  expect(budget(200, [...parts, 8], 40, 5).remaining).toBe(117);
});
