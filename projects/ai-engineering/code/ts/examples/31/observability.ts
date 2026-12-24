/**
 * Chapter 31 Example: Production Observability, Tracing, and Root-Cause Analysis.
 *
 * Demonstrates:
 * 1. OpenTelemetry span aggregation (latency, tokens, estimated cost).
 * 2. 7-Stage Root-Cause diagnostic classifier.
 * 3. Sliding-window semantic drift detection.
 */

export interface Span {
  spanId: string;
  parentSpanId?: string;
  name: string;
  durationMs: number;
  status: "OK" | "ERROR";
  attributes: {
    promptTokens?: number;
    completionTokens?: number;
    model?: string;
    toolName?: string;
    errorType?: string;
    retrievalHits?: number;
  };
}

export interface TraceMetrics {
  totalDurationMs: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  errorCount: number;
}

export function aggregateTrace(spans: Span[]): TraceMetrics {
  let totalTokens = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let errorCount = 0;
  let totalDurationMs = 0;

  for (const span of spans) {
    if (!span.parentSpanId) {
      totalDurationMs = span.durationMs;
    }
    const pt = span.attributes.promptTokens || 0;
    const ct = span.attributes.completionTokens || 0;
    promptTokens += pt;
    completionTokens += ct;
    totalTokens += pt + ct;
    if (span.status === "ERROR") {
      errorCount++;
    }
  }

  // Claude Sonnet 5.5: $2 per million input tokens, $10 per million output
  const estimatedCostUsd =
    (promptTokens / 1_000_000) * 2.0 + (completionTokens / 1_000_000) * 10.0;

  return {
    totalDurationMs,
    totalTokens,
    promptTokens,
    completionTokens,
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(4)),
    errorCount,
  };
}

export type RootCauseStage =
  | "STAGE_1_INGESTION"
  | "STAGE_2_RETRIEVAL"
  | "STAGE_3_PROMPT_CONTEXT"
  | "STAGE_4_MODEL_INFERENCE"
  | "STAGE_5_TOOL_EXECUTION"
  | "STAGE_6_TOOL_OUTPUT"
  | "STAGE_7_GUARDRAIL_EGRESS"
  | "HEALTHY";

export interface DiagnosticResult {
  stage: RootCauseStage;
  culpritSpanId: string | null;
  summary: string;
}

/** Stages are checked in pipeline order: the earliest anomaly is blamed. */
export function diagnoseTrace(spans: Span[]): DiagnosticResult {
  // Check Stage 2: Retrieval
  const retrievalSpan = spans.find(
    (s) =>
      s.name.startsWith("rag.") &&
      (s.attributes.retrievalHits === 0 || s.status === "ERROR"),
  );
  if (retrievalSpan) {
    return {
      stage: "STAGE_2_RETRIEVAL",
      culpritSpanId: retrievalSpan.spanId,
      summary:
        "Zero documents returned from vector search or retrieval index error.",
    };
  }

  // Check Stage 3: Prompt & Context Window (over 32,000 tokens)
  const totalTokens = spans.reduce(
    (acc, s) =>
      acc +
      (s.attributes.promptTokens || 0) +
      (s.attributes.completionTokens || 0),
    0,
  );
  if (totalTokens > 32_000) {
    return {
      stage: "STAGE_3_PROMPT_CONTEXT",
      culpritSpanId: null,
      summary: `Excessive token budget consumption (${totalTokens} tokens) indicating context thrashing or loop.`,
    };
  }

  // Check Stage 4: Model Inference
  const llmErrorSpan = spans.find(
    (s) => s.name.startsWith("chat ") && s.status === "ERROR",
  );
  if (llmErrorSpan) {
    return {
      stage: "STAGE_4_MODEL_INFERENCE",
      culpritSpanId: llmErrorSpan.spanId,
      summary: `Model generation failed: ${llmErrorSpan.attributes.errorType || "inference exception"}.`,
    };
  }

  // Check Stage 5: Tool Execution
  const toolSpan = spans.find(
    (s) => s.name.startsWith("execute_tool") && s.status === "ERROR",
  );
  if (toolSpan) {
    return {
      stage: "STAGE_5_TOOL_EXECUTION",
      culpritSpanId: toolSpan.spanId,
      summary: `Tool '${toolSpan.attributes.toolName || "unknown"}' failed execution: ${toolSpan.attributes.errorType || "unhandled error"}.`,
    };
  }

  return {
    stage: "HEALTHY",
    culpritSpanId: null,
    summary: "All spans succeeded within operational limits.",
  };
}

export function computeSemanticDrift(
  baselineCentroid: number[],
  currentCentroid: number[],
): number {
  if (baselineCentroid.length !== currentCentroid.length) return 1.0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < baselineCentroid.length; i++) {
    dotProduct += baselineCentroid[i] * currentCentroid[i];
    normA += baselineCentroid[i] * baselineCentroid[i];
    normB += currentCentroid[i] * currentCentroid[i];
  }
  if (normA === 0 || normB === 0) return 1.0;
  const cosineSim = dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  const distance = Math.max(0, 1 - cosineSim);
  return Number(distance.toFixed(4));
}

export function runObservabilityPipeline(): void {
  console.log("=== AI Observability & Quality Monitoring Pipeline ===");

  // Trace A: Nominal Healthy Run
  const traceA: Span[] = [
    {
      spanId: "span_101",
      name: "POST /agent/run",
      durationMs: 1420,
      status: "OK",
      attributes: {},
    },
    {
      spanId: "span_102",
      parentSpanId: "span_101",
      name: "rag.hybrid_search",
      durationMs: 110,
      status: "OK",
      attributes: { retrievalHits: 5 },
    },
    {
      spanId: "span_103",
      parentSpanId: "span_101",
      name: "chat claude-sonnet-5-5",
      durationMs: 820,
      status: "OK",
      attributes: {
        promptTokens: 850,
        completionTokens: 120,
        model: "claude-sonnet-5-5",
      },
    },
    {
      spanId: "span_104",
      parentSpanId: "span_101",
      name: "execute_tool query_database",
      durationMs: 240,
      status: "OK",
      attributes: { toolName: "query_database" },
    },
  ];

  const metricsA = aggregateTrace(traceA);
  const diagA = diagnoseTrace(traceA);

  console.log("Trace A (Nominal):");
  console.log(`- Duration: ${metricsA.totalDurationMs}ms`);
  console.log(
    `- Tokens: ${metricsA.totalTokens} (Prompt: ${metricsA.promptTokens}, Completion: ${metricsA.completionTokens})`,
  );
  console.log(`- Estimated Cost: $${metricsA.estimatedCostUsd.toFixed(4)}`);
  console.log(`- Diagnosis: ${diagA.stage} - ${diagA.summary}`);

  // Trace B: Planted Fault: Tool Execution Timeout
  const traceB: Span[] = [
    {
      spanId: "span_201",
      name: "POST /agent/run",
      durationMs: 5100,
      status: "ERROR",
      attributes: {},
    },
    {
      spanId: "span_202",
      parentSpanId: "span_201",
      name: "rag.hybrid_search",
      durationMs: 95,
      status: "OK",
      attributes: { retrievalHits: 3 },
    },
    {
      spanId: "span_203",
      parentSpanId: "span_201",
      name: "execute_tool query_database",
      durationMs: 5000,
      status: "ERROR",
      attributes: {
        toolName: "deploy_service",
        errorType: "ETIMEDOUT",
      },
    },
  ];

  const metricsB = aggregateTrace(traceB);
  const diagB = diagnoseTrace(traceB);

  console.log("\nTrace B (Planted Tool Fault):");
  console.log(`- Duration: ${metricsB.totalDurationMs}ms`);
  console.log(`- Errors: ${metricsB.errorCount}`);
  console.log(`- Diagnosis: ${diagB.stage} (Culprit: ${diagB.culpritSpanId})`);
  console.log(`- Summary: ${diagB.summary}`);

  // Semantic Drift Calculation across sliding 24h window
  const baselineCentroid = [0.85, 0.12, 0.05, 0.02];
  const currentCentroidShifted = [0.45, 0.65, 0.15, 0.08];

  const driftDist = computeSemanticDrift(
    baselineCentroid,
    currentCentroidShifted,
  );
  const driftAlert = driftDist > 0.15;

  console.log("\nSemantic Drift Monitoring (24h Window):");
  console.log(`- Centroid Cosine Distance: ${driftDist.toFixed(4)}`);
  console.log(`- Alert Triggered: ${driftAlert} (Threshold: 0.1500)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runObservabilityPipeline();
}
