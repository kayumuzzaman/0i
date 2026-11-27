import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 36.1: Token Economics Calculator", () => {
  it("calculates monthly break-even queries for AI deployment", () => {
    const calc = new exMod.TokenEconomicsCalculator();
    const result = calc.calculateBreakEven({
      humanHandlingMinutes: 10,
      humanHourlyRate: 40,
      avgInputTokens: 1000,
      avgOutputTokens: 300,
      fixedMonthlyOverhead: 200,
    });

    // Human cost = (10 / 60) * 40 = 6.6667
    // AI cost = (1000 * 2.5 + 300 * 10) / 1,000,000 = (2500 + 3000) / 1,000,000 = 0.0055
    // Unit savings = 6.6667 - 0.0055 = 6.6612
    // Break-even queries = Math.ceil(200 / 6.6612) = 31 queries
    expect(result.breakEvenQueries).toBe(31);
    expect(result.unitSavingsPerQuery).toBeCloseTo(6.6612, 3);
  });
});
