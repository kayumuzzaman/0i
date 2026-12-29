import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

// The v2 judge on the twelve test cases of Chapter 29's example.
const TEST_ROWS: [ExModule.Verdict, ExModule.Verdict | null][] = [
  ["pass", "pass"],
  ["fail", "fail"],
  ["pass", "fail"],
  ["pass", "pass"],
  ["fail", "fail"],
  ["pass", "pass"],
  ["fail", "fail"],
  ["pass", "pass"],
  ["fail", "fail"],
  ["pass", "pass"],
  ["fail", "fail"],
  ["pass", "pass"],
];

describe("Exercise 29.2: calibrate a judge against your own labels", () => {
  it("counts the confusion matrix with pass as the positive class", () => {
    expect(exMod.confusionMatrix(TEST_ROWS)).toEqual({
      tp: 6,
      fn: 1,
      tn: 5,
      fp: 0,
      unparsed: 0,
    });
  });

  it("keeps unparsed replies out of the four cells", () => {
    const m = exMod.confusionMatrix([
      ["pass", null],
      ["fail", null],
      ["fail", "pass"],
    ]);
    expect(m).toEqual({ tp: 0, fn: 0, tn: 0, fp: 1, unparsed: 2 });
  });

  it("computes agreement, TPR, TNR and kappa", () => {
    const r = exMod.rates(exMod.confusionMatrix(TEST_ROWS));
    expect(r.agreement).toBeCloseTo(11 / 12, 10);
    expect(r.tpr).toBeCloseTo(6 / 7, 10);
    expect(r.tnr).toBe(1);
    expect(r.kappa).toBeCloseTo(0.8333, 4);
  });

  it("gives a judge that always says pass a kappa of zero, however high its agreement", () => {
    const rows: [ExModule.Verdict, ExModule.Verdict][] = [
      ...Array.from({ length: 9 }, (): [ExModule.Verdict, ExModule.Verdict] => [
        "pass",
        "pass",
      ]),
      ["fail", "pass"],
    ];
    const r = exMod.rates(exMod.confusionMatrix(rows));
    expect(r.agreement).toBeCloseTo(0.9, 10);
    expect(r.kappa).toBeCloseTo(0, 10);
    expect(r.tnr).toBe(0);
  });

  it("refuses to score nothing", () => {
    expect(() =>
      exMod.rates({ tp: 0, fn: 0, tn: 0, fp: 0, unparsed: 3 }),
    ).toThrow();
  });

  it("corrects a raw pass rate and clamps it", () => {
    expect(exMod.correctedPassRate(0.64, 6 / 7, 1)).toBeCloseTo(0.7467, 4);
    expect(exMod.correctedPassRate(0.62, 0.9, 0.8)).toBeCloseTo(0.6, 10);
    expect(exMod.correctedPassRate(0.1, 0.9, 0.8)).toBe(0);
    expect(exMod.correctedPassRate(0.99, 0.9, 0.95)).toBe(1);
  });

  it("refuses a judge no better than chance", () => {
    expect(() => exMod.correctedPassRate(0.5, 0.5, 0.5)).toThrow();
    expect(() => exMod.correctedPassRate(0.5, 0.3, 0.4)).toThrow();
  });
});
