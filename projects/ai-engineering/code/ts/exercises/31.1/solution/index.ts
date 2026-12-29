/**
 * Exercise 31.1 Solution: OpenTelemetry Trace Tree Aggregator.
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

export function aggregateTraceTree(spans: Span[]): TraceSummary {
  let promptTokens = 0;
  let completionTokens = 0;
  const failedSpanIds: string[] = [];
  let rootDuration = 0;

  for (const span of spans) {
    if (!span.parentSpanId) {
      rootDuration = span.durationMs;
    }
    if (span.status === "ERROR") {
      failedSpanIds.push(span.spanId);
    }
    promptTokens += span.promptTokens || 0;
    completionTokens += span.completionTokens || 0;
  }

  const totalTokens = promptTokens + completionTokens;
  // EXAMPLE prices, not a provider's: $2 per million input tokens, $10 per million output
  const cost =
    (promptTokens / 1_000_000) * 2.0 + (completionTokens / 1_000_000) * 10.0;

  return {
    totalDurationMs: rootDuration,
    totalTokens,
    estimatedCostUsd: Number(cost.toFixed(4)),
    failedSpanIds,
  };
}
