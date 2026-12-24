/**
 * Lab 31 Solution: Production Observability Pipeline, Root-Cause Playbook & Drift Detection.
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
  aggregateTrace(traceId: string, spans: OpenTelemetrySpan[]): TraceSummary {
    let promptTokens = 0;
    let completionTokens = 0;
    let errorCount = 0;
    let maxEndTime = 0;
    let minStartTime = spans.length > 0 ? spans[0].startTimeMs : 0;

    for (const span of spans) {
      if (span.startTimeMs < minStartTime) {
        minStartTime = span.startTimeMs;
      }
      const endTime = span.startTimeMs + span.durationMs;
      if (endTime > maxEndTime) {
        maxEndTime = endTime;
      }

      if (span.status === "ERROR") {
        errorCount++;
      }

      const pt = Number(span.attributes["gen_ai.usage.input_tokens"] || 0);
      const ct = Number(span.attributes["gen_ai.usage.output_tokens"] || 0);
      promptTokens += pt;
      completionTokens += ct;
    }

    const totalTokens = promptTokens + completionTokens;
    // Claude Sonnet 5.5: $2 per million input tokens, $10 per million output
    const cost =
      (promptTokens / 1_000_000) * 2.0 + (completionTokens / 1_000_000) * 10.0;

    return {
      traceId,
      totalDurationMs: Math.max(0, maxEndTime - minStartTime),
      spanCount: spans.length,
      errorCount,
      totalTokens,
      promptTokens,
      completionTokens,
      estimatedCostUsd: Number(cost.toFixed(4)),
    };
  }

  /**
   * Checkpoint 2: 7-Stage Root-Cause Analyzer.
   * Stages are checked in pipeline order: the earliest anomaly is blamed.
   */
  diagnoseRootCause(spans: OpenTelemetrySpan[]): RootCauseDiagnosis {
    // Stage 2: Retrieval
    const ragSpan = spans.find(
      (s) =>
        s.name.startsWith("rag.") &&
        (s.status === "ERROR" ||
          Number(s.attributes["retrieval.hit_count"] ?? -1) === 0),
    );
    if (ragSpan) {
      return {
        stage: "STAGE_2_RETRIEVAL",
        culpritSpanId: ragSpan.spanId,
        summary: "Vector retrieval returned zero documents or query failed.",
        remediationAdvice:
          "Review similarity search thresholds, query expansion, and collection health.",
      };
    }

    // Stage 3: Prompt & Context Window (over 32k tokens or cycle loops)
    const totalTokens = spans.reduce(
      (acc, s) =>
        acc +
        Number(s.attributes["gen_ai.usage.input_tokens"] || 0) +
        Number(s.attributes["gen_ai.usage.output_tokens"] || 0),
      0,
    );
    if (totalTokens > 32_000) {
      return {
        stage: "STAGE_3_PROMPT_CONTEXT",
        culpritSpanId: null,
        summary: `Context window overflow or token thrashing (${totalTokens} tokens).`,
        remediationAdvice:
          "Add trajectory deduplication, loop breakers, and message truncation.",
      };
    }

    // Stage 4: Model Inference
    const llmSpan = spans.find(
      (s) => s.name.startsWith("chat ") && s.status === "ERROR",
    );
    if (llmSpan) {
      const err = String(llmSpan.attributes["error.type"] || "InferenceError");
      return {
        stage: "STAGE_4_MODEL_INFERENCE",
        culpritSpanId: llmSpan.spanId,
        summary: `Model generation failed: ${err}.`,
        remediationAdvice:
          "Check provider rate limits, API quotas, or structured decoding grammars.",
      };
    }

    // Stage 5: Tool Execution
    const toolExecSpan = spans.find(
      (s) => s.name.startsWith("execute_tool") && s.status === "ERROR",
    );
    if (toolExecSpan) {
      const err = String(
        toolExecSpan.attributes["error.type"] || "ExecutionError",
      );
      return {
        stage: "STAGE_5_TOOL_EXECUTION",
        culpritSpanId: toolExecSpan.spanId,
        summary: `Tool execution failed: ${err}.`,
        remediationAdvice:
          "Check external system network timeouts, credentials, and error status.",
      };
    }

    // Stage 6: Tool Output Ingestion
    const toolOutputSpan = spans.find(
      (s) => s.name.startsWith("tool.parse_output") && s.status === "ERROR",
    );
    if (toolOutputSpan) {
      return {
        stage: "STAGE_6_TOOL_OUTPUT",
        culpritSpanId: toolOutputSpan.spanId,
        summary:
          "Agent failed to parse or deserialize tool output observation.",
        remediationAdvice:
          "Verify downstream API JSON contract and truncation limits.",
      };
    }

    // Stage 7: Guardrail / Egress Policy check
    const guardrailSpan = spans.find(
      (s) => s.name.startsWith("guardrail.") && s.status === "ERROR",
    );
    if (guardrailSpan) {
      return {
        stage: "STAGE_7_GUARDRAIL_EGRESS",
        culpritSpanId: guardrailSpan.spanId,
        summary:
          "Egress guardrail policy violation or sensitive data leakage blocked.",
        remediationAdvice:
          "Inspect filtered output for PII or prohibited instruction patterns.",
      };
    }

    return {
      stage: "HEALTHY",
      culpritSpanId: null,
      summary: "Trace succeeded with no pipeline faults detected.",
      remediationAdvice: "No remediation required.",
    };
  }

  /**
   * Checkpoint 3: Sliding-Window Semantic Drift Detection.
   */
  detectSemanticDrift(
    baselineCentroid: number[],
    currentCentroid: number[],
    threshold = 0.2,
  ): DriftAlert {
    if (baselineCentroid.length !== currentCentroid.length) {
      return {
        driftDistance: 1.0,
        alertTriggered: true,
        threshold,
        recommendation: "Dimension mismatch between embedding vectors.",
      };
    }

    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < baselineCentroid.length; i++) {
      dot += baselineCentroid[i] * currentCentroid[i];
      normA += baselineCentroid[i] * baselineCentroid[i];
      normB += currentCentroid[i] * currentCentroid[i];
    }

    let distance = 1.0;
    if (normA > 0 && normB > 0) {
      const cosineSim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
      distance = Math.max(0, 1.0 - cosineSim);
    }
    const driftDistance = Number(distance.toFixed(4));
    const alertTriggered = driftDistance > threshold;

    return {
      driftDistance,
      alertTriggered,
      threshold,
      recommendation: alertTriggered
        ? "Semantic drift exceeds threshold. Trigger topic re-clustering and update golden evaluation sets."
        : "Semantic distribution stable within nominal boundaries.",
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

/**
 * An in-memory OTLP-style collector: spans are exported through a typed seam,
 * grouped by trace, and token centroids are computed from the real exported
 * attributes so drift alerts are measured rather than authored.
 */
export class InMemorySpanCollector {
  private exported: ExportedSpan[] = [];

  export(
    spans: Array<OpenTelemetrySpan & { traceId?: string }>,
    exportedAtMs = 0,
  ): number {
    for (const span of spans) {
      this.exported.push({
        traceId: span.traceId ?? "default",
        span,
        exportedAtMs,
      });
    }
    return spans.length;
  }

  getSpans(): ExportedSpan[] {
    return [...this.exported];
  }

  getTrace(traceId: string): OpenTelemetrySpan[] {
    return this.exported
      .filter((e) => e.traceId === traceId)
      .map((e) => e.span);
  }

  /** Normalised [input, output] token centroid for a half-open time window. */
  centroid(startMs: number, endMs: number): number[] {
    let input = 0;
    let output = 0;
    for (const e of this.exported) {
      if (e.span.startTimeMs >= startMs && e.span.startTimeMs < endMs) {
        input += Number(e.span.attributes["gen_ai.usage.input_tokens"] ?? 0);
        output += Number(e.span.attributes["gen_ai.usage.output_tokens"] ?? 0);
      }
    }
    const total = input + output;
    return total === 0 ? [0, 0] : [input / total, output / total];
  }

  /** Compare consecutive windows with the pipeline's real drift detector. */
  monitorWindows(
    windowSizeMs: number,
    threshold = 0.2,
    pipeline = new ObservabilityPipeline(),
  ): WindowDrift[] {
    if (this.exported.length === 0) return [];
    const times = this.exported.map((e) => e.span.startTimeMs);
    const min = Math.min(...times);
    const max = Math.max(...times);
    const result: WindowDrift[] = [];
    let previous: number[] | null = null;
    let index = 0;
    for (let start = min; start <= max; start += windowSizeMs, index++) {
      const current = this.centroid(start, start + windowSizeMs);
      if (current[0] === 0 && current[1] === 0) continue;
      if (previous) {
        const drift = pipeline.detectSemanticDrift(
          previous,
          current,
          threshold,
        );
        result.push({
          fromWindow: index - 1,
          toWindow: index,
          distance: drift.driftDistance,
          alertTriggered: drift.alertTriggered,
        });
      }
      previous = current;
    }
    return result;
  }
}
