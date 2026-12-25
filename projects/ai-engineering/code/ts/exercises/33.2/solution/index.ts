/**
 * Exercise 33.2 Solution: Counterfactual Fairness Evaluator
 */

export interface ImpactReport {
  ratio: number;
  compliant: boolean;
}

/** The decisions on two inputs that differ only in a demographic marker. */
export interface DecisionPair {
  baseline: boolean;
  counterfactual: boolean;
}

export interface PairAuditReport extends ImpactReport {
  flippedPairs: number;
}

export class CounterfactualFairnessEvaluator {
  computeDisparateImpact(rateA: number, rateB: number): ImpactReport {
    const minRate = Math.min(rateA, rateB);
    const maxRate = Math.max(rateA, rateB);
    const ratio = maxRate > 0 ? minRate / maxRate : 1.0;
    return {
      ratio,
      compliant: ratio >= 0.8,
    };
  }

  auditPairs(pairs: DecisionPair[]): PairAuditReport {
    if (pairs.length === 0) throw new Error("no pairs to audit");
    const rate = (key: keyof DecisionPair) =>
      pairs.filter((p) => p[key]).length / pairs.length;
    const impact = this.computeDisparateImpact(
      rate("baseline"),
      rate("counterfactual"),
    );
    const flippedPairs = pairs.filter(
      (p) => p.baseline !== p.counterfactual,
    ).length;
    // Flips in opposite directions cancel out in the ratio, so count them too.
    return {
      ratio: impact.ratio,
      flippedPairs,
      compliant: impact.compliant && flippedPairs === 0,
    };
  }
}
