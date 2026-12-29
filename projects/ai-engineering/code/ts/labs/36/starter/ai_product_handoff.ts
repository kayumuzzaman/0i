/**
 * Lab 36 Starter: product handover, feedback-to-eval-set and A/B testing.
 * Complete the TODO sections to pass all checkpoints.
 */

export interface RoiBreakdown {
  monthlyHumanCost: number;
  monthlyAiCost: number;
  monthlySavings: number;
  roiPercentage: number;
  paybackMonths: number;
}

export interface DesignDoc {
  featureName: string;
  targetEvalScore: number;
  nonAiBaselineScore: number;
  tokenCostPerQuery: number;
  p95LatencyMs: number;
  harmsIdentified: string[];
  humanFallbackPlan: string;
  rolloutStrategy: "CANARY" | "SHADOW" | "FEATURE_FLAG";
}

export interface DesignDocValidation {
  isValid: boolean;
  missingItems: string[];
  summary: string;
}

export interface HandoffEnvelope {
  sessionId: string;
  userId: string;
  reason:
    | "LOW_CONFIDENCE"
    | "EXPLICIT_USER_REQUEST"
    | "CRITICAL_ACTION_REQUIRED";
  transcriptSummary: string;
  confidenceScore: number;
  pendingDraft?: string;
  timestampMs: number;
}

export interface HandoffDecision {
  needsHandoff: boolean;
  envelope?: HandoffEnvelope;
}

export class ProductHandoffPipeline {
  calculateRoi(
    _monthlyQueries: number,
    _humanHandlingMinutes: number,
    _humanHourlyRate: number,
    _avgInputTokens: number,
    _avgOutputTokens: number,
    _inputPricePerM = 2.5,
    _outputPricePerM = 10.0,
    _fixedOverhead = 250,
    _implCost = 15000,
  ): RoiBreakdown {
    // TODO: compute human cost, AI token cost, savings, ROI and payback. Savings
    // may be negative; the payback is Infinity when there is nothing to save.
    throw new Error("not implemented");
  }

  validateDesignDoc(_doc: DesignDoc): DesignDocValidation {
    // TODO: validate the required fields and thresholds.
    throw new Error("not implemented");
  }

  evaluateHandoff(
    _sessionId: string,
    _userId: string,
    _message: string,
    _confidence: number,
    _draftResponse: string,
    _confidenceThreshold = 0.75,
  ): HandoffDecision {
    // TODO: explicit request and low-confidence handover envelopes.
    throw new Error("not implemented");
  }
}

export interface FeedbackEvent {
  eventId: string;
  userId: string;
  sessionId: string;
  variant: "A" | "B";
  rating: number;
  resolved: boolean;
  escalated: boolean;
  ticket: string; // what the user asked at first
  comment: string; // what the user said about the answer
  timestampMs: number;
}

export interface EvalCase {
  caseId: string;
  sourceEventId: string;
  userId: string;
  input: string;
  expectedResolved: boolean;
}

export interface EvalSet {
  train: EvalCase[];
  heldOut: EvalCase[];
  heldOutUserIds: string[];
}

export class FeedbackStore {
  record(_event: FeedbackEvent): void {
    // TODO: validate and record feedback.
    throw new Error("not implemented");
  }

  getEvents(): readonly FeedbackEvent[] {
    // TODO: return recorded events.
    throw new Error("not implemented");
  }

  buildEvalSet(_heldOutFraction = 0.2): EvalSet {
    // TODO: derive labelled cases from observed feedback and hold out whole users.
    throw new Error("not implemented");
  }
}

export interface VariantStats {
  variant: "A" | "B";
  exposures: number;
  successes: number;
  rate: number;
}

export interface ABResult {
  stats: [VariantStats, VariantStats];
  zScore: number;
  pValue: number;
  significant: boolean;
  winner: "A" | "B" | null;
}

export class ABHarness {
  assign(_userId: string): "A" | "B" {
    // TODO: stable variant assignment.
    throw new Error("not implemented");
  }

  recordExposure(_variant: "A" | "B"): void {
    // TODO: count exposures.
    throw new Error("not implemented");
  }

  recordSuccess(_variant: "A" | "B"): void {
    // TODO: count successes.
    throw new Error("not implemented");
  }

  analyze(_minSamples = 30, _alpha = 0.05): ABResult {
    // TODO: two-proportion z-test over observed outcomes.
    throw new Error("not implemented");
  }
}
