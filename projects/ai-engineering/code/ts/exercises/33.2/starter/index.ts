/**
 * Exercise 33.2 Starter: Counterfactual Fairness Evaluator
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
  computeDisparateImpact(_rateA: number, _rateB: number): ImpactReport {
    // TODO: Calculate four-fifths disparate impact ratio and compliance
    return { ratio: 0, compliant: false };
  }

  auditPairs(_pairs: DecisionPair[]): PairAuditReport {
    // TODO: Compute the ratio from the two approval rates and count the pairs in which the
    // decision changed. Compliant needs both: the four-fifths line, and no changed decision
    return { ratio: 0, flippedPairs: 0, compliant: false };
  }
}
