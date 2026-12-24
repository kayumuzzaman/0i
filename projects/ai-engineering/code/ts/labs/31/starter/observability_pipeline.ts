/**
 * Lab 31 Starter: Production Observability Pipeline, Root-Cause Playbook & Drift Detection.
 */

export interface OpenTelemetrySpan {
  spanId: string;
  parentSpanId?: string;
  name: string;
  service: string;
  startTimeMs: number;
  durationMs: number;
  status: "OK" | "ERROR";
  attributes: Record<string, unknown>;
}

export interface TraceSummary {
  traceId: string;
  totalDurationMs: number;
  spanCount: number;
  errorCount: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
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

export interface RootCauseDiagnosis {
  stage: RootCauseStage;
  culpritSpanId: string | null;
  summary: string;
  remediationAdvice: string;
}

export interface DriftAlert {
  driftDistance: number;
  alertTriggered: boolean;
  threshold: number;
  recommendation: string;
}

export class ObservabilityPipeline {
  /**
   * Checkpoint 1: Aggregate OpenTelemetry trace spans.
   */
  aggregateTrace(traceId: string, _spans: OpenTelemetrySpan[]): TraceSummary {
    // TODO: Calculate total wall duration, token sums, cost estimation, and error count.
    // Cost at Claude Sonnet 5.5 rates: $2 per million input tokens, $10 per million output.
    return {
      traceId,
      totalDurationMs: 0,
      spanCount: 0,
      errorCount: 0,
      totalTokens: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  /**
   * Checkpoint 2: 7-Stage Root-Cause Analyzer.
   */
  diagnoseRootCause(_spans: OpenTelemetrySpan[]): RootCauseDiagnosis {
    // TODO: Pinpoint failure stage across retrieval, context, inference, tools, and guardrails.
    // Check the stages in pipeline order (2 first, 7 last) over every span: blame the earliest.
    return {
      stage: "HEALTHY",
      culpritSpanId: null,
      summary: "",
      remediationAdvice: "",
    };
  }

  /**
   * Checkpoint 3: Sliding-Window Semantic Drift Detection.
   */
  detectSemanticDrift(
    _baselineCentroid: number[],
    _currentCentroid: number[],
    threshold = 0.2,
  ): DriftAlert {
    // TODO: Compute cosine distance between centroid vectors and emit alert if above threshold
    return {
      driftDistance: 0,
      alertTriggered: false,
      threshold,
      recommendation: "",
    };
  }
}

export interface ExportedSpan {
  traceId: string;
  span: OpenTelemetrySpan;
  exportedAtMs: number;
}

export interface WindowDrift {
  fromWindow: number;
  toWindow: number;
  distance: number;
  alertTriggered: boolean;
}

// TODO: implement an in-memory OTel-style collector with computed drift alerts.
export class InMemorySpanCollector {
  export(
    _spans: Array<OpenTelemetrySpan & { traceId?: string }>,
    _exportedAtMs = 0,
  ): number {
    return 0;
  }
  getSpans(): ExportedSpan[] {
    return [];
  }
  getTrace(_traceId: string): OpenTelemetrySpan[] {
    return [];
  }
  centroid(_startMs: number, _endMs: number): number[] {
    return [0, 0];
  }
  monitorWindows(_windowSizeMs: number, _threshold = 0.2): WindowDrift[] {
    return [];
  }
}
