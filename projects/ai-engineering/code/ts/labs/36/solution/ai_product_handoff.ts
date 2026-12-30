/**
 * Lab 36 Solution: product handover, feedback-to-eval-set and A/B testing.
 *
 * Feedback events are recorded into a store, labelled eval cases are derived
 * from observed outcomes (a held-out split by user), and an A/B harness runs a
 * two-proportion z-test over real exposures/outcomes. No gold label is ever
 * placed in an eval input, and held-out users never enter the training split.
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

// A request for a person is a phrase. A bare "agent" also matches "user agent".
// "need an operator" is left out: it may be a Kubernetes one.
const PERSON = String.raw`(?:(?:a|an|the|your) )?(?:(?:real|live|actual|human) )?(?:human|person|agent|representative|operator|someone|somebody)\b`;
const HUMAN_REQUEST = [
  String.raw`\b(?:talk|speak|chat)(?:ing)? (?:to|with) ${PERSON}`,
  String.raw`\b(?:transfer|connect|escalate|put) me (?:to|with|through to) ${PERSON}`,
  String.raw`\bget me (?:a|an) (?:(?:real|live|actual) )?(?:human|person|agent|representative|operator)\b`,
  String.raw`\b(?:want|need) (?:a |an )?(?:(?:real|live|actual) )?(?:human|person|representative)\b`,
  String.raw`\b(?:real|live|actual) (?:person|human)\b|\b(?:human|live) agent\b`,
  String.raw`^\W*(?:human|agent|representative|operator)(?:,? please)?\W*$`,
].map((pattern) => new RegExp(pattern, "i"));

export class ProductHandoffPipeline {
  calculateRoi(
    monthlyQueries: number,
    humanHandlingMinutes: number,
    humanHourlyRate: number,
    avgInputTokens: number,
    avgOutputTokens: number,
    inputPricePerM = 2.5,
    outputPricePerM = 10.0,
    fixedOverhead = 250,
    implCost = 15000,
  ): RoiBreakdown {
    const humanHours = (monthlyQueries * humanHandlingMinutes) / 60;
    const monthlyHumanCost = humanHours * humanHourlyRate;
    const tokenCost =
      (monthlyQueries * avgInputTokens * inputPricePerM) / 1_000_000 +
      (monthlyQueries * avgOutputTokens * outputPricePerM) / 1_000_000;
    const monthlyAiCost = tokenCost + fixedOverhead;
    // Negative when the feature costs more than the work it replaces.
    const monthlySavings = monthlyHumanCost - monthlyAiCost;
    const roiPercentage =
      implCost > 0 ? ((monthlySavings * 12) / implCost) * 100 : 0;
    const paybackMonths =
      monthlySavings > 0 ? implCost / monthlySavings : Number.POSITIVE_INFINITY;
    return {
      monthlyHumanCost,
      monthlyAiCost,
      monthlySavings,
      roiPercentage,
      paybackMonths,
    };
  }

  validateDesignDoc(doc: DesignDoc): DesignDocValidation {
    const missing: string[] = [];
    if (!doc.featureName.trim()) missing.push("featureName");
    if (doc.targetEvalScore <= doc.nonAiBaselineScore)
      missing.push("targetEvalScore_must_exceed_nonAiBaseline");
    if (doc.tokenCostPerQuery <= 0) missing.push("tokenCostPerQuery");
    if (doc.p95LatencyMs <= 0 || doc.p95LatencyMs > 5000)
      missing.push("p95LatencyMs_under_5s");
    if (doc.harmsIdentified.length === 0) missing.push("harmsIdentified");
    if (!doc.humanFallbackPlan.trim()) missing.push("humanFallbackPlan");
    const isValid = missing.length === 0;
    return {
      isValid,
      missingItems: missing,
      summary: isValid
        ? `Design doc for '${doc.featureName}' approved: target ${doc.targetEvalScore} vs baseline ${doc.nonAiBaselineScore}.`
        : `Design doc rejected: ${missing.join(", ")}`,
    };
  }

  evaluateHandoff(
    sessionId: string,
    userId: string,
    message: string,
    confidence: number,
    draftResponse: string,
    confidenceThreshold = 0.75,
  ): HandoffDecision {
    if (HUMAN_REQUEST.some((pattern) => pattern.test(message))) {
      return {
        needsHandoff: true,
        envelope: {
          sessionId,
          userId,
          reason: "EXPLICIT_USER_REQUEST",
          transcriptSummary: `User requested human assistance: "${message}"`,
          confidenceScore: confidence,
          pendingDraft: draftResponse,
          timestampMs: 1700000000000,
        },
      };
    }
    if (confidence < confidenceThreshold) {
      return {
        needsHandoff: true,
        envelope: {
          sessionId,
          userId,
          reason: "LOW_CONFIDENCE",
          transcriptSummary: `Model confidence ${confidence.toFixed(2)} below ${confidenceThreshold.toFixed(2)}.`,
          confidenceScore: confidence,
          pendingDraft: draftResponse,
          timestampMs: 1700000000000,
        },
      };
    }
    return { needsHandoff: false };
  }
}

// ---------------------------------------------------------------------------
// Feedback -> eval set
// ---------------------------------------------------------------------------

export interface FeedbackEvent {
  eventId: string;
  userId: string;
  sessionId: string;
  variant: "A" | "B";
  /** Observed user rating, 1..5. */
  rating: number;
  resolved: boolean;
  escalated: boolean;
  /** The user's own words: the only thing that becomes an eval input. */
  ticket: string; // what the user asked at first
  comment: string; // what the user said about the answer
  timestampMs: number;
}

export interface EvalCase {
  caseId: string;
  sourceEventId: string;
  userId: string;
  input: string;
  /** Derived from observed outcomes only; kept out of `input`. */
  expectedResolved: boolean;
}

export interface EvalSet {
  train: EvalCase[];
  heldOut: EvalCase[];
  heldOutUserIds: string[];
}

/** FNV-1a (32-bit): stable across runs and well-distributed for sequential ids. */
function stableBucket(userId: string, salt = ""): number {
  let h = 2166136261;
  const text = `${salt}:${userId}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 100;
}

export class FeedbackStore {
  private events: FeedbackEvent[] = [];

  record(event: FeedbackEvent): void {
    if (
      !Number.isInteger(event.rating) ||
      event.rating < 1 ||
      event.rating > 5
    ) {
      throw new Error("rating must be an integer from 1 to 5");
    }
    if (!event.comment.trim()) throw new Error("feedback needs a user comment");
    this.events.push(event);
  }

  getEvents(): readonly FeedbackEvent[] {
    return this.events;
  }

  /** Build labelled eval cases from observed feedback; hold out whole users. */
  buildEvalSet(heldOutFraction = 0.2): EvalSet {
    const heldOutUserIds = Array.from(
      new Set(this.events.map((e) => e.userId)),
    ).filter(
      (userId) =>
        stableBucket(userId, "eval") < Math.round(heldOutFraction * 100),
    );
    const heldOut = new Set(heldOutUserIds);

    const cases = this.events.map((event) => ({
      caseId: `eval_${event.eventId}`,
      sourceEventId: event.eventId,
      userId: event.userId,
      input: event.ticket,
      expectedResolved: event.resolved && !event.escalated && event.rating >= 4,
    }));

    return {
      train: cases.filter((c) => !heldOut.has(c.userId)),
      heldOut: cases.filter((c) => heldOut.has(c.userId)),
      heldOutUserIds,
    };
  }
}

// ---------------------------------------------------------------------------
// A/B harness
// ---------------------------------------------------------------------------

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

/** Abramowitz & Stegun 7.1.26 normal CDF approximation. */
function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly =
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const cdf = 1 - (Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI)) * poly;
  return x >= 0 ? cdf : 1 - cdf;
}

export class ABHarness {
  private exposures = { A: 0, B: 0 };
  private successes = { A: 0, B: 0 };
  private readonly assigned = new Map<string, "A" | "B">();

  assign(userId: string): "A" | "B" {
    const existing = this.assigned.get(userId);
    if (existing) return existing;
    const variant = stableBucket(userId, "ab") % 2 === 0 ? "A" : "B";
    this.assigned.set(userId, variant);
    return variant;
  }

  recordExposure(variant: "A" | "B"): void {
    this.exposures[variant]++;
  }

  recordSuccess(variant: "A" | "B"): void {
    this.successes[variant]++;
  }

  /** Two-proportion z-test on observed outcomes (normal approximation). */
  analyze(minSamples = 30, alpha = 0.05): ABResult {
    const stats: [VariantStats, VariantStats] = (["A", "B"] as const).map(
      (variant) => ({
        variant,
        exposures: this.exposures[variant],
        successes: this.successes[variant],
        rate:
          this.exposures[variant] > 0
            ? this.successes[variant] / this.exposures[variant]
            : 0,
      }),
    ) as [VariantStats, VariantStats];

    const [a, b] = stats;
    const ready = a.exposures >= minSamples && b.exposures >= minSamples;
    const pooled =
      a.exposures + b.exposures > 0
        ? (a.successes + b.successes) / (a.exposures + b.exposures)
        : 0;
    const se = Math.sqrt(
      pooled *
        (1 - pooled) *
        (1 / Math.max(1, a.exposures) + 1 / Math.max(1, b.exposures)),
    );
    const zScore = se > 0 ? (b.rate - a.rate) / se : 0;
    const pValue = 2 * (1 - normalCdf(Math.abs(zScore)));
    const critical = alpha === 0.05 ? 1.96 : alpha === 0.01 ? 2.576 : 1.96;
    const significant = ready && Math.abs(zScore) > critical;
    return {
      stats,
      zScore,
      pValue,
      significant,
      winner: significant ? (zScore > 0 ? "B" : "A") : null,
    };
  }
}
