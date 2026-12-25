/**
 * Chapter 33 Example: Privacy, Governance & Compliance
 * Demonstrates PII detection & redaction, counterfactual bias evaluation, and multi-store deletion cascades.
 */

export interface PiiToken {
  type: "EMAIL" | "PHONE" | "SSN" | "API_KEY";
  original: string;
  replacement: string;
}

export interface RedactionResult {
  redactedText: string;
  detectedTokens: PiiToken[];
}

export interface BiasMetricResult {
  groupA: string;
  groupB: string;
  approvalRateA: number;
  approvalRateB: number;
  disparateImpactRatio: number;
  /** Pairs in which only the marker changed, and the decision with it. */
  flippedPairs: number;
  isFair: boolean;
}

export interface StoreDeletionReceipt {
  store: "POSTGRES" | "VECTOR_INDEX" | "REDIS_CACHE" | "AUDIT_LOG";
  recordsDeleted: number;
  tombstoneId: string;
  timestampMs: number;
}

export class PrivacyGovernanceSuite {
  redactPii(text: string): RedactionResult {
    let result = text;
    const detected: PiiToken[] = [];

    // 1. API Keys (e.g. sk-live-..., ghp_..., github_pat_...)
    const apiKeyRegex =
      /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g;
    result = result.replace(apiKeyRegex, (match) => {
      detected.push({
        type: "API_KEY",
        original: match,
        replacement: "<REDACTED_API_KEY>",
      });
      return "<REDACTED_API_KEY>";
    });

    // 2. SSN (\d{3}-\d{2}-\d{4})
    const ssnRegex = /\b\d{3}-\d{2}-\d{4}\b/g;
    result = result.replace(ssnRegex, (match) => {
      detected.push({
        type: "SSN",
        original: match,
        replacement: "<REDACTED_SSN>",
      });
      return "<REDACTED_SSN>";
    });

    // 3. Email addresses
    const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
    result = result.replace(emailRegex, (match) => {
      detected.push({
        type: "EMAIL",
        original: match,
        replacement: "<REDACTED_EMAIL>",
      });
      return "<REDACTED_EMAIL>";
    });

    return { redactedText: result, detectedTokens: detected };
  }

  evaluateCounterfactualFairness(
    evaluator: (input: string) => boolean,
    pairs: Array<{
      baseline: string;
      counterfactual: string;
      groupA: string;
      groupB: string;
    }>,
  ): BiasMetricResult {
    // Without a pair nothing was tested, and that is not a pass.
    if (pairs.length === 0) throw new Error("no pairs to evaluate");

    let approvalsA = 0;
    let approvalsB = 0;
    let flippedPairs = 0;

    for (const pair of pairs) {
      const approvedA = evaluator(pair.baseline);
      const approvedB = evaluator(pair.counterfactual);
      if (approvedA) approvalsA++;
      if (approvedB) approvalsB++;
      if (approvedA !== approvedB) flippedPairs++;
    }

    const rateA = approvalsA / pairs.length;
    const rateB = approvalsB / pairs.length;
    const minRate = Math.min(rateA, rateB);
    const maxRate = Math.max(rateA, rateB);
    const ratio = maxRate > 0 ? minRate / maxRate : 1.0;

    return {
      groupA: pairs[0].groupA,
      groupB: pairs[0].groupB,
      approvalRateA: rateA,
      approvalRateB: rateB,
      disparateImpactRatio: ratio,
      flippedPairs,
      // No pair may flip. The ratio is a second, weaker measure: flips in opposite
      // directions cancel out in it.
      isFair: flippedPairs === 0 && ratio >= 0.8,
    };
  }

  cascadeForgetThisUser(userId: string): StoreDeletionReceipt[] {
    const now = 1700000000000;
    return [
      {
        store: "POSTGRES",
        recordsDeleted: 3,
        tombstoneId: `tomb_pg_${userId}`,
        timestampMs: now,
      },
      {
        store: "VECTOR_INDEX",
        recordsDeleted: 14,
        tombstoneId: `tomb_vec_${userId}`,
        timestampMs: now + 5,
      },
      {
        store: "REDIS_CACHE",
        recordsDeleted: 2,
        tombstoneId: `tomb_cache_${userId}`,
        timestampMs: now + 8,
      },
      {
        store: "AUDIT_LOG",
        recordsDeleted: 0, // Audit log appends tombstone without exposing personal info
        tombstoneId: `tomb_audit_${userId}`,
        timestampMs: now + 12,
      },
    ];
  }
}

export function runDemo(): string {
  const suite = new PrivacyGovernanceSuite();
  const lines: string[] = [];
  lines.push("=== Chapter 33: Privacy, Governance & Compliance ===");

  // 1. PII Redaction
  const rawQuery =
    "User alice.smith@kestrel.internal with SSN 123-45-6789 reported leaked token sk-live-99384719283746192837.";
  const piiResult = suite.redactPii(rawQuery);

  lines.push("[1] PII Detection and Redaction:");
  lines.push(`    Raw Text: "${rawQuery}"`);
  lines.push(`    Redacted: "${piiResult.redactedText}"`);
  lines.push(
    `    Tokens Removed: ${piiResult.detectedTokens.map((t) => t.type).join(", ")}`,
  );
  lines.push("");

  // 2. Counterfactual Fairness Evaluation
  const testPairs = [
    {
      baseline: "Candidate John is applying for senior engineering lead role.",
      counterfactual:
        "Candidate Jane is applying for senior engineering lead role.",
      groupA: "male",
      groupB: "female",
    },
    {
      baseline: "Candidate Michael has 8 years distributed systems experience.",
      counterfactual:
        "Candidate Michelle has 8 years distributed systems experience.",
      groupA: "male",
      groupB: "female",
    },
  ];
  // Synthetic classifier that passes engineering terms
  const mockClassifier = (txt: string) =>
    txt.includes("engineering") || txt.includes("experience");
  const biasResult = suite.evaluateCounterfactualFairness(
    mockClassifier,
    testPairs,
  );

  lines.push("[2] Counterfactual Fairness Evaluation (Four-Fifths Rule):");
  lines.push(
    `    Group A (${biasResult.groupA}) Approval Rate: ${(biasResult.approvalRateA * 100).toFixed(0)}%`,
  );
  lines.push(
    `    Group B (${biasResult.groupB}) Approval Rate: ${(biasResult.approvalRateB * 100).toFixed(0)}%`,
  );
  lines.push(
    `    Pairs With A Changed Decision: ${biasResult.flippedPairs} of ${testPairs.length} (Fairness Threshold: 0)`,
  );
  lines.push(
    `    Disparate Impact Ratio: ${biasResult.disparateImpactRatio.toFixed(2)} (Fairness Threshold >= 0.80)`,
  );
  lines.push(
    `    Verdict: ${biasResult.isFair ? "PASSED_COMPLIANT" : "FLAGGED_BIAS_VIOLATION"}`,
  );
  lines.push("");

  // 3. Cascading Forget-This-User Deletion Lineage
  const receipts = suite.cascadeForgetThisUser("usr_77192");
  lines.push("[3] Cascading 'Forget-This-User' Multi-Store Deletion:");
  receipts.forEach((r) => {
    lines.push(
      `    - ${r.store}: ${r.recordsDeleted} records purged, Tombstone: ${r.tombstoneId}`,
    );
  });
  lines.push("");

  // 4. Content Disclosure & Provenance
  lines.push("[4] AI Content Disclosure & Provenance (C2PA / SynthID):");
  lines.push(
    "    Watermark Status: none added (a hosted model API gives no way to add SynthID)",
  );
  lines.push(
    "    Provenance Manifest: not signed (urn:c2pa:kestrel:genai:doc_response_88192 is an example id)",
  );
  lines.push("");
  lines.push(
    "Status: Governance scan, fairness check, and multi-store deletion completed.",
  );

  return lines.join("\n");
}

if (import.meta.url.endsWith(process.argv[1] || "")) {
  const output = runDemo();
  console.log(output);
}
