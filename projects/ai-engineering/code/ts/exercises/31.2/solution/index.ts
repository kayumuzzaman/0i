/**
 * Exercise 31.2 Solution: 7-Stage Root-Cause Diagnostic Classifier.
 */

export interface SpanRecord {
  spanId: string;
  name: string;
  status: "OK" | "ERROR";
  attributes: Record<string, unknown>;
}

export type PipelineStage =
  | "STAGE_2_RETRIEVAL"
  | "STAGE_3_PROMPT_CONTEXT"
  | "STAGE_4_MODEL_INFERENCE"
  | "STAGE_5_TOOL_EXECUTION"
  | "STAGE_6_TOOL_OUTPUT"
  | "STAGE_7_GUARDRAIL_EGRESS"
  | "HEALTHY";

export interface DiagnosticReport {
  stage: PipelineStage;
  culpritSpanId: string | null;
  errorMessage: string;
}

/** Stages are checked in pipeline order: the earliest anomaly is blamed. */
export function classifyRootCause(spans: SpanRecord[]): DiagnosticReport {
  // Check Retrieval (Stage 2)
  const ragSpan = spans.find(
    (s) =>
      s.name.startsWith("rag.") &&
      (s.status === "ERROR" || Number(s.attributes.hits ?? -1) === 0),
  );
  if (ragSpan) {
    return {
      stage: "STAGE_2_RETRIEVAL",
      culpritSpanId: ragSpan.spanId,
      errorMessage: "Zero retrieval results returned",
    };
  }

  // Check Context Overflow / Loops (Stage 3)
  const totalTokens = spans.reduce(
    (acc, s) => acc + Number(s.attributes.tokens || 0),
    0,
  );
  if (totalTokens > 30_000) {
    return {
      stage: "STAGE_3_PROMPT_CONTEXT",
      culpritSpanId: null,
      errorMessage: `Context tokens exceeded limit: ${totalTokens}`,
    };
  }

  // Check Model Inference (Stage 4)
  const llmSpan = spans.find(
    (s) => s.name.startsWith("chat ") && s.status === "ERROR",
  );
  if (llmSpan) {
    return {
      stage: "STAGE_4_MODEL_INFERENCE",
      culpritSpanId: llmSpan.spanId,
      errorMessage: String(
        llmSpan.attributes["error.type"] || "InferenceError",
      ),
    };
  }

  // Check Tool Execution (Stage 5)
  const toolExec = spans.find(
    (s) => s.name.startsWith("execute_tool") && s.status === "ERROR",
  );
  if (toolExec) {
    return {
      stage: "STAGE_5_TOOL_EXECUTION",
      culpritSpanId: toolExec.spanId,
      errorMessage: String(toolExec.attributes["error.type"] || "ToolError"),
    };
  }

  // Check Tool Output (Stage 6)
  const outputSpan = spans.find(
    (s) => s.name.startsWith("tool.parse") && s.status === "ERROR",
  );
  if (outputSpan) {
    return {
      stage: "STAGE_6_TOOL_OUTPUT",
      culpritSpanId: outputSpan.spanId,
      errorMessage: String(
        outputSpan.attributes["error.type"] || "DeserializationError",
      ),
    };
  }

  // Check Guardrail (Stage 7)
  const guard = spans.find(
    (s) => s.name.startsWith("guardrail.") && s.status === "ERROR",
  );
  if (guard) {
    return {
      stage: "STAGE_7_GUARDRAIL_EGRESS",
      culpritSpanId: guard.spanId,
      errorMessage: String(guard.attributes["error.type"] || "PolicyViolation"),
    };
  }

  return {
    stage: "HEALTHY",
    culpritSpanId: null,
    errorMessage: "",
  };
}
