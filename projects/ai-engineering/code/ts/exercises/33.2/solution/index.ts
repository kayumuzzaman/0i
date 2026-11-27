/**
 * Exercise 33.2 Solution: Counterfactual Fairness Evaluator
 */

export interface ImpactReport {
  ratio: number;
  compliant: boolean;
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
}
