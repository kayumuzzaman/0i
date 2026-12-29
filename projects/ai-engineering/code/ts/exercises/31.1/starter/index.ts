/**
 * Exercise 31.1 Starter: OpenTelemetry Trace Tree Aggregator.
 */

export interface Span {
  spanId: string;
  parentSpanId?: string;
  name: string;
  durationMs: number;
  status: "OK" | "ERROR";
  promptTokens?: number;
  completionTokens?: number;
}

export interface TraceSummary {
  totalDurationMs: number;
  totalTokens: number;
  estimatedCostUsd: number;
  failedSpanIds: string[];
}

export function aggregateTraceTree(_spans: Span[]): TraceSummary {
  // TODO: Aggregate duration, token counts, cost estimate, and failed span IDs.
  // Cost at EXAMPLE prices, not a provider's: $2 per million input tokens, $10 per million output.
  return {
    totalDurationMs: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
    failedSpanIds: [],
  };
}
