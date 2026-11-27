import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { DEFAULTS, loadThresholds, route } =
  await load<typeof Solution>("index");
const dir = mkdtempSync(join(tmpdir(), "ex08-1-"));

function config(thresholds: unknown): string {
  const path = join(dir, `${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(path, JSON.stringify({ thresholds }));
  return path;
}

it("the shipped router.json holds the defaults", () => {
  const shipped = join(process.env.BOOK_TARGET ?? "", "router.json");
  expect(loadThresholds(shipped)).toEqual(DEFAULTS);
});
it("reads thresholds from the file, which changes the routing", () => {
  const tuned = { low: 0.1, medium: 0.3, high: 0.6 };
  const loaded = loadThresholds(config(tuned));
  expect(loaded).toEqual(tuned);
  expect(route(0.35)).toBe("low");
  expect(route(0.35, loaded)).toBe("medium");
  expect(route(0.65, loaded)).toBe("high");
  expect(route(0.05, loaded)).toBe("none");
});
it("accepts equal thresholds and the ends of the range", () => {
  const edge = { low: 0, medium: 0.5, high: 0.5 };
  expect(loadThresholds(config(edge))).toEqual(edge);
  expect(loadThresholds(config({ low: 1, medium: 1, high: 1 }))).toEqual({
    low: 1,
    medium: 1,
    high: 1,
  });
});
it("rejects out-of-order, out-of-range, missing or non-numeric thresholds", () => {
  for (const bad of [
    { low: 0.5, medium: 0.2, high: 0.8 },
    { low: 0.2, medium: 0.9, high: 0.8 },
    { low: -0.1, medium: 0.5, high: 0.8 },
    { low: 0.2, medium: 0.5, high: 1.5 },
    { low: 0.2, medium: 0.5 },
    { low: "0.2", medium: 0.5, high: 0.8 },
    null,
  ]) {
    expect(() => loadThresholds(config(bad))).toThrow(Error);
  }
});
