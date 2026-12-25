/**
 * Chapter 36 Example: Building AI Products & Human Handover
 * Demonstrates ROI economics calculation, design doc validation, and confidence-gated human handover.
 */

export interface RoiEstimate {
  monthlyHumanCost: number;
  monthlyAiCost: number;
  monthlySavings: number;
  roiPercentage: number;
  paybackMonths: number;
}

export interface DesignDocInput {
  featureName: string;
  targetEvalScore: number;
  nonAiBaselineScore: number;
  tokenCostPerQuery: number;
  p95LatencyMs: number;
  harmsIdentified: string[];
  humanFallbackPlan: string;
  rolloutStrategy: "CANARY" | "SHADOW" | "FEATURE_FLAG";
}

export interface DesignDocValidationResult {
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

export class ProductScopingSuite {
  calculateEconomics(
    monthlyQueries: number,
    humanHandlingMinutes: number,
    humanHourlyRate: number,
    avgInputTokens: number,
    avgOutputTokens: number,
    inputPricePerMillion = 2.5,
    outputPricePerMillion = 10.0,
    implementationCost = 15000,
  ): RoiEstimate {
    // Human cost
    const humanHours = (monthlyQueries * humanHandlingMinutes) / 60;
    const monthlyHumanCost = humanHours * humanHourlyRate;

    // AI cost
    const tokenCost =
      (monthlyQueries * avgInputTokens * inputPricePerMillion) / 1_000_000 +
      (monthlyQueries * avgOutputTokens * outputPricePerMillion) / 1_000_000;
    const monthlyAiCost = tokenCost + 250; // + $250 infra / DB overhead

    // Negative when the feature costs more than the work it replaces.
    const monthlySavings = monthlyHumanCost - monthlyAiCost;
    const annualSavings = monthlySavings * 12;
    const roiPercentage =
      implementationCost > 0 ? (annualSavings / implementationCost) * 100 : 0;
    const paybackMonths =
      monthlySavings > 0
        ? implementationCost / monthlySavings
        : Number.POSITIVE_INFINITY;

    return {
      monthlyHumanCost,
      monthlyAiCost,
      monthlySavings,
      roiPercentage,
      paybackMonths,
    };
  }

  validateDesignDoc(doc: DesignDocInput): DesignDocValidationResult {
    const missing: string[] = [];

    if (!doc.featureName || doc.featureName.trim() === "")
      missing.push("featureName");
    if (doc.targetEvalScore <= doc.nonAiBaselineScore) {
      missing.push("targetEvalScore_must_exceed_nonAiBaseline");
    }
    if (doc.tokenCostPerQuery <= 0) missing.push("tokenCostPerQuery");
    if (doc.p95LatencyMs <= 0 || doc.p95LatencyMs > 5000)
      missing.push("p95LatencyMs_under_5s");
    if (doc.harmsIdentified.length === 0) missing.push("harmsIdentified");
    if (!doc.humanFallbackPlan || doc.humanFallbackPlan.trim() === "")
      missing.push("humanFallbackPlan");

    const isValid = missing.length === 0;
    const summary = isValid
      ? `Design doc for '${doc.featureName}' approved: Target eval ${doc.targetEvalScore} vs baseline ${doc.nonAiBaselineScore}.`
      : `Design doc rejected: Missing or invalid items: ${missing.join(", ")}`;

    return { isValid, missingItems: missing, summary };
  }

  evaluateTurnHandoff(
    sessionId: string,
    userId: string,
    userMessage: string,
    modelConfidence: number,
    draftResponse: string,
    confidenceThreshold = 0.75,
  ): { needsHandoff: boolean; envelope?: HandoffEnvelope } {
    const isExplicitRequest = HUMAN_REQUEST.some((pattern) =>
      pattern.test(userMessage),
    );

    if (isExplicitRequest) {
      return {
        needsHandoff: true,
        envelope: {
          sessionId,
          userId,
          reason: "EXPLICIT_USER_REQUEST",
          transcriptSummary: `User explicitly requested human assistance: "${userMessage}"`,
          confidenceScore: modelConfidence,
          pendingDraft: draftResponse,
          timestampMs: 1700000000000,
        },
      };
    }

    if (modelConfidence < confidenceThreshold) {
      return {
        needsHandoff: true,
        envelope: {
          sessionId,
          userId,
          reason: "LOW_CONFIDENCE",
          transcriptSummary: `Model confidence (${modelConfidence.toFixed(2)}) below threshold (${confidenceThreshold.toFixed(2)}).`,
          confidenceScore: modelConfidence,
          pendingDraft: draftResponse,
          timestampMs: 1700000000000,
        },
      };
    }

    return { needsHandoff: false };
  }
}

export function runDemo(): string {
  const suite = new ProductScopingSuite();
  const lines: string[] = [];
  lines.push("=== Chapter 36: Building AI Products & Human Handover ===");

  // 1. ROI & Economics
  const eco = suite.calculateEconomics(10000, 12, 45, 1200, 350);
  lines.push("[1] AI Feature Economics & ROI Projection:");
  lines.push(`    Monthly Workload: 10,000 queries`);
  lines.push(
    `    Manual Human Handling Cost: $${eco.monthlyHumanCost.toFixed(2)}/mo`,
  );
  lines.push(
    `    Automated AI Operation Cost: $${eco.monthlyAiCost.toFixed(2)}/mo`,
  );
  lines.push(`    Net Monthly Savings: $${eco.monthlySavings.toFixed(2)}/mo`);
  lines.push(
    `    Annualized ROI: ${eco.roiPercentage.toFixed(0)}% (Payback Period: ${eco.paybackMonths.toFixed(1)} months)`,
  );
  lines.push("");

  // 2. Design Doc Validation
  const doc: DesignDocInput = {
    featureName: "Lore Outage Runbook Copilot",
    targetEvalScore: 0.92,
    nonAiBaselineScore: 0.68,
    tokenCostPerQuery: 0.0065,
    p95LatencyMs: 1850,
    harmsIdentified: [
      "Stale runbook instructions leading to prolonged outage",
      "Hallucinated port numbers causing network connection errors",
    ],
    humanFallbackPlan:
      "Automatic handoff to on-call Slack channel #incident-response with context summary.",
    rolloutStrategy: "CANARY",
  };
  const valResult = suite.validateDesignDoc(doc);
  lines.push("[2] AI Feature Design Doc Review:");
  lines.push(`    Feature Name: '${doc.featureName}'`);
  lines.push(
    `    Validation Status: ${valResult.isValid ? "SPEC_APPROVED" : "SPEC_REJECTED"}`,
  );
  lines.push(`    Summary: ${valResult.summary}`);
  lines.push("");

  // 3. Confidence-Gated Human Handover
  const handoffCase = suite.evaluateTurnHandoff(
    "sess_49201",
    "usr_sre_88",
    "Can you patch the live BGP route table directly right now?",
    0.54,
    "I can execute bgp_route_update tool if you confirm.",
    0.75,
  );
  lines.push("[3] Confidence-Gated Human Handover Protocol:");
  if (handoffCase.needsHandoff && handoffCase.envelope) {
    lines.push("    Handover Status: TRIGGERED");
    lines.push(`    Reason: ${handoffCase.envelope.reason}`);
    lines.push(
      `    Confidence Score: ${handoffCase.envelope.confidenceScore.toFixed(2)} (Threshold: 0.75)`,
    );
    lines.push(
      `    Handoff Summary: ${handoffCase.envelope.transcriptSummary}`,
    );
    lines.push(`    Transferred To: Human Operator Dispatch Queue`);
  }
  lines.push("");
  lines.push(
    "Status: Product economics verified, design doc passed, and handover protocol active.",
  );

  return lines.join("\n");
}

if (import.meta.url.endsWith(process.argv[1] || "")) {
  const output = runDemo();
  console.log(output);
}
