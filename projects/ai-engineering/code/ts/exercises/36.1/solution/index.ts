/**
 * Exercise 36.1 Solution: Token Economics & Break-Even Calculator
 */

export interface BreakEvenParams {
  humanHandlingMinutes: number;
  humanHourlyRate: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  inputPricePerM?: number;
  outputPricePerM?: number;
  fixedMonthlyOverhead?: number;
}

export class TokenEconomicsCalculator {
  calculateBreakEven(params: BreakEvenParams): {
    breakEvenQueries: number;
    unitSavingsPerQuery: number;
  } {
    const inputPrice = params.inputPricePerM ?? 2.5;
    const outputPrice = params.outputPricePerM ?? 10.0;
    const fixedOverhead = params.fixedMonthlyOverhead ?? 250;

    const humanCostPerQuery =
      (params.humanHandlingMinutes / 60) * params.humanHourlyRate;
    const aiCostPerQuery =
      (params.avgInputTokens * inputPrice +
        params.avgOutputTokens * outputPrice) /
      1_000_000;

    const unitSavings = humanCostPerQuery - aiCostPerQuery;
    if (unitSavings <= 0) {
      throw new Error(
        "AI cost exceeds human cost; break-even cannot be reached.",
      );
    }

    const breakEvenQueries = Math.ceil(fixedOverhead / unitSavings);
    return {
      breakEvenQueries,
      unitSavingsPerQuery: Number(unitSavings.toFixed(4)),
    };
  }
}
