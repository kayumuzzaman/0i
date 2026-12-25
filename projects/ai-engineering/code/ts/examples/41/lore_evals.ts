/**
 * Chapter 41 Example: Lore Continuous Evals, Tracing & Drift Detection
 * Demonstrates offline eval suites, distributed trace root-cause analysis, and metric drift alerting.
 */

export interface SpanRecord {
  name: string;
  durationMs: number;
  attributes: Record<string, unknown>;
}

export interface EvalMetrics {
  recallAtK: number;
  faithfulnessScore: number;
  ungroundedCount: number;
}

export type RootCauseType =
  | "RETRIEVAL_MISS"
  | "CONTEXT_EXCISION"
  | "GENERATION_HALLUCINATION"
  | "UNKNOWN";

export interface RootCauseReport {
  incidentId: string;
  query: string;
  output: string;
  rootCause: RootCauseType;
  details: string[];
}

export interface DriftAlert {
  metric: string;
  baselineMean: number;
  currentMean: number;
  delta: number;
  driftPercentage: number;
  severity: "SEVERITY_LOW" | "SEVERITY_MEDIUM" | "SEVERITY_HIGH";
  message: string;
}

export class LoreEvalEngine {
  computeRecallAtK(
    retrieved: string[][],
    relevant: string[][],
    k: number,
  ): number {
    if (retrieved.length === 0 || retrieved.length !== relevant.length)
      return 0;
    let totalRecall = 0;
    for (let i = 0; i < retrieved.length; i++) {
      const topK = retrieved[i].slice(0, k);
      const rel = relevant[i];
      if (rel.length === 0) continue;
      const matched = topK.filter((id) => rel.includes(id));
      totalRecall += matched.length / rel.length;
    }
    return totalRecall / retrieved.length;
  }

  evaluateFaithfulness(
    claims: string[],
    context: string,
  ): { score: number; ungrounded: string[] } {
    if (claims.length === 0) return { score: 1.0, ungrounded: [] };
    const contextLower = context.toLowerCase();
    const ungrounded: string[] = [];

    const numbersInContext: string[] = context.match(/\b\d+\b/g) || [];

    for (const claim of claims) {
      const words = claim
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, "")
        .split(" ")
        .filter((w) => w.length >= 3);

      const numbersInClaim: string[] = claim.match(/\b\d+\b/g) || [];
      const numbersMatch = numbersInClaim.every((num) =>
        numbersInContext.includes(num),
      );

      const matches = words.filter((w) => contextLower.includes(w));
      const ratio = words.length > 0 ? matches.length / words.length : 1;
      if (ratio < 0.7 || !numbersMatch) {
        ungrounded.push(claim);
      }
    }

    const score = (claims.length - ungrounded.length) / claims.length;
    return { score, ungrounded };
  }

  diagnoseBadAnswer(
    incidentId: string,
    query: string,
    output: string,
    claims: string[],
    retrievedDocs: Array<{ id: string; similarity: number; text: string }>,
    promptContext: string,
    requiredEvidence: string[],
  ): RootCauseReport {
    const details: string[] = [];

    const normalize = (text: string) =>
      text.toLowerCase().replace(/\s+/g, " ").trim();
    const evidence = requiredEvidence.map(normalize).filter(Boolean);
    if (evidence.length === 0) {
      throw new Error("requiredEvidence must name what the answer needs");
    }
    const prompt = normalize(promptContext);
    const delivered = evidence.every((needed) => prompt.includes(needed));
    const relevant = retrievedDocs.filter((doc) => doc.similarity >= 0.7);
    const retrieved = evidence.every((needed) =>
      relevant.some((doc) => normalize(doc.text).includes(needed)),
    );

    if (!delivered && !retrieved) {
      details.push(
        "Retrieval step did not return the evidence the answer needs.",
      );
      return {
        incidentId,
        query,
        output,
        rootCause: "RETRIEVAL_MISS",
        details,
      };
    }

    const topDoc = relevant[0];
    details.push(
      topDoc
        ? `Retrieval Span: Retrieved doc '${topDoc.id}' with similarity ${topDoc.similarity.toFixed(2)}.`
        : "Retrieval Span: No retrieved document; the prompt got the evidence elsewhere.",
    );

    if (!delivered) {
      details.push(
        "Retrieved evidence was dropped or excised during prompt assembly.",
      );
      return {
        incidentId,
        query,
        output,
        rootCause: "CONTEXT_EXCISION",
        details,
      };
    }

    details.push(
      `Context Span: Prompt context included the evidence '${requiredEvidence.join("', '")}'.`,
    );
    const { ungrounded } = this.evaluateFaithfulness(claims, promptContext);
    if (ungrounded.length > 0) {
      details.push(
        "Root Cause Classification: GENERATION_HALLUCINATION (groundedness mismatch)",
      );
      return {
        incidentId,
        query,
        output,
        rootCause: "GENERATION_HALLUCINATION",
        details,
      };
    }

    details.push("Root Cause Classification: UNKNOWN");
    return { incidentId, query, output, rootCause: "UNKNOWN", details };
  }

  /**
   * For a metric where higher is better. Only the last `windowSize` values count,
   * or old good values would hide a new problem. The drop keeps its sign: a metric
   * that got better has a negative drift and fires no alert.
   */
  checkDrift(
    metric: string,
    baselineMean: number,
    values: number[],
    thresholdPercent = 0.15,
    windowSize = 50,
  ): DriftAlert | null {
    if (values.length === 0) return null;
    const window = values.slice(-windowSize);
    const currentMean = window.reduce((a, b) => a + b, 0) / window.length;
    const delta = baselineMean - currentMean;
    const driftPercentage = baselineMean > 0 ? delta / baselineMean : 0;

    if (driftPercentage >= thresholdPercent) {
      const severity =
        driftPercentage > 0.18 ? "SEVERITY_HIGH" : "SEVERITY_MEDIUM";
      const message = `${severity} - Metric ${metric} drifted ${(driftPercentage * 100).toFixed(2)}% below baseline (threshold: ${(thresholdPercent * 100).toFixed(2)}%)`;
      return {
        metric,
        baselineMean,
        currentMean,
        delta,
        driftPercentage,
        severity,
        message,
      };
    }
    return null;
  }
}

export function runDemo(): string {
  const engine = new LoreEvalEngine();
  const lines: string[] = [];
  lines.push(
    "=== Lore Chapter 41: Continuous Evals, Tracing & Drift Detection ===",
  );

  // 1. Continuous Offline Eval Suite
  const retrievedQueries = [
    ["doc_runbook_auth", "doc_runbook_tokens", "doc_runbook_vault"],
  ];
  const relevantQueries = [
    ["doc_runbook_auth", "doc_runbook_tokens", "doc_runbook_vault"],
  ];
  const recall = engine.computeRecallAtK(retrievedQueries, relevantQueries, 3);
  const faith = engine.evaluateFaithfulness(
    ["The authentication gateway requires OAuth2 bearer tokens."],
    "The authentication gateway requires OAuth2 bearer tokens stored in the secure vault.",
  );

  lines.push("[1] Continuous Offline Eval Suite:");
  lines.push(
    `    Recall@3: ${recall.toFixed(2)} (3 of 3 relevant documents retrieved)`,
  );
  lines.push(
    `    Faithfulness Score: ${faith.score.toFixed(2)} (${faith.ungrounded.length} ungrounded claims detected)`,
  );
  lines.push("");

  // 2. Distributed Trace Span Waterfall
  const spans: SpanRecord[] = [
    { name: "query_expansion", durationMs: 12, attributes: {} },
    { name: "hybrid_retrieval", durationMs: 34, attributes: { docs: 3 } },
    { name: "rerank_and_filter", durationMs: 18, attributes: { docs: 2 } },
    {
      name: "llm_generation",
      durationMs: 145,
      attributes: { prompt_tokens: 310, completion_tokens: 82 },
    },
  ];

  lines.push("[2] Distributed Trace Span Waterfall:");
  lines.push(
    `    - Span: ${spans[0].name} (Duration: ${spans[0].durationMs}ms)`,
  );
  lines.push(
    `    - Span: ${spans[1].name} (Duration: ${spans[1].durationMs}ms, docs: 3)`,
  );
  lines.push(
    `    - Span: ${spans[2].name} (Duration: ${spans[2].durationMs}ms, docs: 2)`,
  );
  lines.push(
    `    - Span: ${spans[3].name} (Duration: ${spans[3].durationMs}ms, prompt_tokens: 310, completion_tokens: 82)`,
  );
  lines.push("");

  // 3. Root-Causing Bad Answer
  const badQuery =
    "What is the maximum allowed batch size for the ingestion queue?";
  const badOutput = "The batch size is 500 records.";
  const claims = ["The batch size is 500 records."];
  const retrievedDocs = [
    {
      id: "doc_ingestion_v2",
      similarity: 0.91,
      text: "The ingestion queue batch size is capped at 200 records per worker thread.",
    },
  ];
  const promptContext =
    "The ingestion queue batch size is capped at 200 records per worker thread.";
  const diagnosis = engine.diagnoseBadAnswer(
    "INC-402",
    badQuery,
    badOutput,
    claims,
    retrievedDocs,
    promptContext,
    ["capped at 200 records"],
  );

  lines.push("[3] Root-Causing Bad Answer (Audit Incident INC-402):");
  lines.push(`    Query: '${diagnosis.query}'`);
  lines.push(
    `    Output: '${diagnosis.output}' (WRONG - actual runbook says 200)`,
  );
  lines.push("    Diagnostic Analysis:");
  lines.push(`    - ${diagnosis.details[0]}`);
  lines.push(`    - ${diagnosis.details[1]}`);
  lines.push(`    - ${diagnosis.details[2]}`);
  lines.push("");

  // 4. Metric Drift Detection & Alerting
  // 200 good queries, then 50 bad ones: the mean of all 250 would hide the drop.
  const recallScores = [...Array(200).fill(0.92), ...Array(50).fill(0.74)];
  const alert = engine.checkDrift(
    "retrieval_recall_at_3",
    0.92,
    recallScores,
    0.15,
  );

  lines.push("[4] Metric Drift Detection & Alerting:");
  lines.push("    Metric: retrieval_recall_at_3");
  lines.push("    Baseline Mean: 0.92");
  lines.push("    Current Window Mean (last 50 queries): 0.74");
  lines.push("    Degradation Delta: 0.18 (19.57% drift)");
  if (alert) {
    lines.push(`    Alert Fired: ${alert.message}`);
  }
  lines.push("");
  lines.push(
    "Status: Evals, root-cause trace diagnostics, and drift alerts completed.",
  );

  return lines.join("\n");
}

if (import.meta.url.endsWith(process.argv[1] || "")) {
  const output = runDemo();
  console.log(output);
}
