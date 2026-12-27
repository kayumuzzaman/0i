import { randomBytes } from "node:crypto";

type TraceContext = { traceId: string; spanId: string; sampled: boolean };

export function parseTraceparent(header: string): TraceContext | undefined {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(header);
  if (!m || /^0+$/.test(m[1]) || /^0+$/.test(m[2])) return undefined;
  return { traceId: m[1], spanId: m[2], sampled: (parseInt(m[3], 16) & 1) === 1 };
}

export function formatTraceparent(c: TraceContext): string {
  return `00-${c.traceId}-${c.spanId}-${c.sampled ? "01" : "00"}`;
}

/** A new span in the same trace: the trace ID is kept, the span ID is new. */
export function childOf(parent: TraceContext): TraceContext {
  return { traceId: parent.traceId, spanId: randomBytes(8).toString("hex"), sampled: parent.sampled };
}

/** Starts a trace, deciding once whether it is sampled. Every service downstream follows the decision. */
export function startTrace(sampleRate: number): TraceContext {
  const traceId = randomBytes(16).toString("hex");
  const sampled = parseInt(traceId.slice(-8), 16) / 2 ** 32 < sampleRate;
  return { traceId, spanId: randomBytes(8).toString("hex"), sampled };
}
