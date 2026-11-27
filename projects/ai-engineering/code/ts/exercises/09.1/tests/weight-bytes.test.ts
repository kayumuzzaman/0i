import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { weightBytes } = await load<typeof Solution>("index");

it("uses the bits each dtype names", () => {
  expect(weightBytes(8_000_000_000, "fp32")).toBe(32_000_000_000);
  expect(weightBytes(8_000_000_000, "fp16")).toBe(16_000_000_000);
  expect(weightBytes(8_000_000_000, "q8")).toBe(8_000_000_000);
  expect(weightBytes(8_000_000_000, "q4")).toBe(4_000_000_000);
});
it("rounds a partial byte up", () => {
  expect(weightBytes(7, "q4")).toBe(4);
  expect(weightBytes(1, "q4")).toBe(1);
  expect(weightBytes(3, "q8")).toBe(3);
});
it("rejects an unknown dtype and bad parameter counts", () => {
  expect(() => weightBytes(10, "q2" as "q4")).toThrow(Error);
  expect(() => weightBytes(10, "toString" as "q4")).toThrow(Error);
  for (const n of [
    0,
    -1,
    0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(() => weightBytes(n, "fp16")).toThrow(Error);
  }
});
it("rejects a result beyond the safe integer range", () => {
  expect(() => weightBytes(Number.MAX_SAFE_INTEGER, "fp32")).toThrow(Error);
  expect(weightBytes(Number.MAX_SAFE_INTEGER, "q8")).toBe(
    Number.MAX_SAFE_INTEGER,
  );
});
