import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const ex = await load<typeof ExModule>("index");

// 100 drafts: scores 0.00 to 0.99; every draft from 0.60 up is right,
// below 0.60 every second draft is wrong.
const drafts = (): [number, boolean][] =>
  Array.from({ length: 100 }, (_, i): [number, boolean] => [
    i / 100,
    i >= 60 || i % 2 === 0,
  ]);

describe("Exercise 36.2: choose a review threshold you can defend", () => {
  it("computes the Wilson lower bound", () => {
    expect(ex.wilsonLower(60, 63)).toBeCloseTo(0.8691, 4);
    expect(ex.wilsonLower(40, 40)).toBeCloseTo(0.9124, 4);
    expect(ex.wilsonLower(0, 0)).toBe(0);
  });

  it("does not trust the raw share", () => {
    const d = drafts();
    const choice = ex.chooseThreshold(d, 0.9, 20);
    expect(choice).not.toBeNull();
    expect([choice?.threshold, choice?.sent, choice?.correct]).toEqual([
      0.6, 40, 40,
    ]);
    expect(choice?.lowerBound ?? 0).toBeCloseTo(0.9124, 4);
    expect(choice?.reviewShare ?? 0).toBeCloseTo(0.6, 9);
    // At 0.56 the raw share is 42/44 = 0.955, above the target, but its lower bound is not.
    const sent = d.filter(([s]) => s >= 0.56).map(([, ok]) => ok);
    expect(sent.filter(Boolean).length / sent.length).toBeGreaterThan(0.9);
    expect(
      ex.wilsonLower(sent.filter(Boolean).length, sent.length),
    ).toBeLessThan(0.9);
  });

  it("returns null when too few drafts would be sent", () => {
    expect(ex.chooseThreshold(drafts(), 0.99, 20)).toBeNull();
    expect(
      ex.chooseThreshold(
        Array.from({ length: 5 }, (): [number, boolean] => [0.9, true]),
        0.5,
        10,
      ),
    ).toBeNull();
  });
});
