/**
 * Exercise 31.2 Starter: 7-Stage Root-Cause Diagnostic Classifier.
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

export function classifyRootCause(_spans: SpanRecord[]): DiagnosticReport {
  // TODO: Implement diagnostic classification logic across the 7 pipeline stages.
  // Check the stages in pipeline order (2 first, 7 last) over every span: blame the earliest.
  return {
    stage: "HEALTHY",
    culpritSpanId: null,
    errorMessage: "",
  };
}
