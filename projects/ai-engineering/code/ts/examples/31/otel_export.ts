/**
 * Chapter 31's example: trace an LLM call and a tool call, and export OTLP/JSON.
 *
 * Run it with `pnpm exec tsx examples/31/otel_export.ts` from `code/ts`. The
 * output is recorded in `otel_export.txt`, and the Python twin prints the same
 * lines and writes byte-identical export files.
 *
 * It records two requests to Kestrel's docs assistant as OpenTelemetry spans
 * that follow the GenAI semantic conventions: a server span for the HTTP
 * request, a retrieval span, two `chat` client spans for the model calls and an
 * `execute_tool` span for the tool call between them. In the second request the
 * tool times out. Then it encodes the spans as OTLP/JSON, one `TracesData`
 * object per line, which is the format of the OpenTelemetry file exporter and
 * of the body of an OTLP/HTTP request with `Content-Type: application/json`.
 *
 * **What is real and what is not.** The OpenTelemetry SDK is not installed for
 * this book, so this is a small tracer written with the standard library. The
 * span names, attributes, kinds and status codes follow the conventions, and
 * the encoding follows the OTLP/JSON rules (hex ids, integer enums, 64-bit
 * integers as decimal strings); the test file checks those rules. The model
 * calls are not made: their token counts and timings are EXAMPLE values, and a
 * fixed clock and seeded ids make the output repeatable. `--out FILE` writes
 * the export. `--send URL` posts it to an OTLP/HTTP endpoint such as a local
 * collector on `http://localhost:4318/v1/traces`; the repository's
 * run-untested.yml check does that against a real collector, which the book's
 * machine does not have.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

/** 2026-12-27T09:00:00Z, in nanoseconds since the Unix epoch. */
const START_NS = 1_798_362_000n * 1_000_000_000n;
const KIND: Record<string, number> = { INTERNAL: 1, SERVER: 2, CLIENT: 3 };
export const STATUS_ERROR = 2;
const RESOURCE: Record<string, Value> = {
  "service.name": "kestrel-docs-assistant",
  "deployment.environment.name": "dev",
};
const SCOPE = { name: "kestrel.docs-assistant", version: "0.1.0" };
const MODEL = "llama3.2";

export type Value = string | number | boolean | string[];

export interface Span {
  traceId: string;
  spanId: string;
  parentId: string | null;
  name: string;
  kind: string;
  startMs: number;
  endMs: number;
  attributes: Record<string, Value>;
  error: string | null;
}

const sha256 = (s: string) =>
  createHash("sha256").update(s, "utf8").digest("hex");

// #region tracer
/** Just enough of a tracer: ids from a seed, times from a fixed clock, spans kept in order. */
export class Tracer {
  readonly traceId: string;
  readonly spans: Span[] = [];
  private count = 0;
  private seed: string;

  constructor(seed: string) {
    this.seed = seed;
    this.traceId = sha256(`trace:${seed}`).slice(0, 32);
  }

  start(
    name: string,
    kind: string,
    atMs: number,
    parent: Span | null,
    attributes: Record<string, Value>,
  ): Span {
    this.count++;
    const span: Span = {
      traceId: this.traceId,
      spanId: sha256(`span:${this.seed}:${this.count}`).slice(0, 16),
      parentId: parent ? parent.spanId : null,
      name,
      kind,
      startMs: atMs,
      endMs: 0,
      attributes: { ...attributes },
      error: null,
    };
    this.spans.push(span);
    return span;
  }

  static end(
    span: Span,
    atMs: number,
    error: string | null = null,
    attributes: Record<string, Value> = {},
  ): void {
    span.endMs = atMs;
    Object.assign(span.attributes, attributes);
    span.error = error;
  }
}
// #endregion tracer

// #region request
/**
 * One request to the docs assistant ("may we close this incident?"), recorded with the GenAI conventions.
 *
 * Prompts and replies are not recorded: the conventions make message content opt-in.
 */
export function tracedRequest(seed: string, toolFails: boolean): Tracer {
  const t = new Tracer(seed);
  const conversation = `conv-${seed}`;
  const root = t.start("POST /ask", "SERVER", 0, null, {
    "http.request.method": "POST",
    "http.route": "/ask",
    "gen_ai.conversation.id": conversation,
  });

  const retrieval = t.start("retrieval", "INTERNAL", 5, root, {
    "gen_ai.operation.name": "retrieval",
    "gen_ai.data_source.id": "kestrel-docs",
    "gen_ai.retrieval.top_k": 3,
  });
  Tracer.end(retrieval, 90);

  const chat = (atMs: number) =>
    t.start(`chat ${MODEL}`, "CLIENT", atMs, root, {
      "gen_ai.operation.name": "chat",
      "gen_ai.provider.name": "ollama",
      "gen_ai.request.model": MODEL,
      "server.address": "localhost",
      "server.port": 11434,
      "gen_ai.conversation.id": conversation,
    });

  const first = chat(92);
  Tracer.end(first, 700, null, {
    "gen_ai.response.model": MODEL,
    "gen_ai.usage.input_tokens": 812,
    "gen_ai.usage.output_tokens": 24,
    "gen_ai.response.finish_reasons": ["tool_calls"],
  });

  const tool = t.start("execute_tool get_ticket", "INTERNAL", 702, root, {
    "gen_ai.operation.name": "execute_tool",
    "gen_ai.tool.name": "get_ticket",
    "gen_ai.tool.type": "function",
    "gen_ai.tool.call.id": `call-${seed}-1`,
  });
  if (toolFails)
    Tracer.end(tool, 5702, "get_ticket timed out after 5000 ms", {
      "error.type": "timeout",
    });
  else Tracer.end(tool, 760);

  const second = chat(tool.endMs + 2);
  Tracer.end(second, tool.endMs + (toolFails ? 600 : 880), null, {
    "gen_ai.response.model": MODEL,
    "gen_ai.usage.input_tokens": toolFails ? 940 : 903,
    "gen_ai.usage.output_tokens": toolFails ? 18 : 61,
    "gen_ai.response.finish_reasons": ["stop"],
  });

  Tracer.end(root, second.endMs + 10, null, {
    "http.response.status_code": 200,
  });
  return t;
}
// #endregion request

// #region encode
/** OTLP/JSON AnyValue: 64-bit integers are decimal strings, arrays wrap their values. */
export function anyValue(v: Value): Record<string, unknown> {
  if (typeof v === "boolean") return { boolValue: v };
  if (typeof v === "number") return { intValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(anyValue) } };
  return { stringValue: v };
}

const keyValues = (attrs: Record<string, Value>) =>
  Object.entries(attrs).map(([key, v]) => ({ key, value: anyValue(v) }));

export function encodeSpan(s: Span): Record<string, unknown> {
  const out: Record<string, unknown> = { traceId: s.traceId, spanId: s.spanId };
  if (s.parentId) out.parentSpanId = s.parentId;
  return Object.assign(out, {
    name: s.name,
    kind: KIND[s.kind],
    startTimeUnixNano: String(START_NS + BigInt(s.startMs) * 1_000_000n),
    endTimeUnixNano: String(START_NS + BigInt(s.endMs) * 1_000_000n),
    attributes: keyValues(s.attributes),
    status: s.error ? { code: STATUS_ERROR, message: s.error } : {},
  });
}

/** One TracesData object: resource, then instrumentation scope, then spans. */
export function tracesData(t: Tracer): Record<string, unknown> {
  return {
    resourceSpans: [
      {
        resource: { attributes: keyValues(RESOURCE) },
        scopeSpans: [{ scope: { ...SCOPE }, spans: t.spans.map(encodeSpan) }],
      },
    ],
  };
}
// #endregion encode

/** The file exporter's format: one compact JSON object per line, each ending in a newline. */
export const exportLines = (tracers: Tracer[]) =>
  tracers.map((t) => `${JSON.stringify(tracesData(t))}\n`).join("");

type JsonSpan = {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: unknown;
  startTimeUnixNano: unknown;
  endTimeUnixNano: string;
  attributes: { key: string; value: Record<string, unknown> }[];
  status: { code?: number };
};
const spansOf = (line: string): JsonSpan[] =>
  (
    JSON.parse(line).resourceSpans as { scopeSpans: { spans: JsonSpan[] }[] }[]
  ).flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans));

// #region check
/** The OTLP/JSON rules this exporter promises, checked on what it wrote. */
export function checkLine(line: string): string[] {
  const problems: string[] = [];
  const spans = spansOf(line);
  const ids = new Set(spans.map((s) => s.spanId));
  const hex = (s: string, n: number) => s.length === n && /^[0-9a-f]+$/.test(s);
  for (const s of spans) {
    if (!hex(s.traceId, 32))
      problems.push(`${s.name}: traceId is not 32 hex digits`);
    if (!hex(s.spanId, 16))
      problems.push(`${s.name}: spanId is not 16 hex digits`);
    if (s.parentSpanId !== undefined && !ids.has(s.parentSpanId))
      problems.push(`${s.name}: parent is not in this trace`);
    if (!Number.isInteger(s.kind))
      problems.push(`${s.name}: kind is not an integer`);
    if (
      !(
        typeof s.startTimeUnixNano === "string" &&
        /^\d+$/.test(s.startTimeUnixNano)
      )
    ) {
      problems.push(`${s.name}: start time is not a decimal string`);
    }
    if (BigInt(s.endTimeUnixNano) < BigInt(s.startTimeUnixNano as string))
      problems.push(`${s.name}: ends before it starts`);
    const names = new Set(s.attributes.map((a) => a.key));
    if (
      (s.name.startsWith("chat ") || s.name.startsWith("execute_tool ")) &&
      !names.has("gen_ai.operation.name")
    ) {
      problems.push(`${s.name}: no gen_ai.operation.name`);
    }
  }
  return problems;
}
// #endregion check

function attr(span: JsonSpan, key: string): unknown {
  const a = span.attributes.find((x) => x.key === key);
  if (!a) return null;
  const v = a.value;
  if ("intValue" in v) return Number(v.intValue);
  if ("arrayValue" in v)
    return (v.arrayValue as { values: { stringValue: string }[] }).values.map(
      (x) => x.stringValue,
    );
  return Object.values(v)[0];
}

function showTree(t: Tracer): void {
  const depth = new Map<string | null, number>([[null, -1]]);
  for (const s of t.spans) {
    depth.set(s.spanId, (depth.get(s.parentId) as number) + 1);
    const notes: string[] = [];
    if ("gen_ai.usage.input_tokens" in s.attributes) {
      notes.push(
        `in ${s.attributes["gen_ai.usage.input_tokens"]}, out ${s.attributes["gen_ai.usage.output_tokens"]}`,
      );
      notes.push(
        `finish ${(s.attributes["gen_ai.response.finish_reasons"] as string[]).join(",")}`,
      );
    }
    if ("http.response.status_code" in s.attributes)
      notes.push(`HTTP ${s.attributes["http.response.status_code"]}`);
    if (s.error) notes.push(`ERROR ${s.attributes["error.type"]}: ${s.error}`);
    const label = `${"  ".repeat(depth.get(s.spanId) as number)}${s.name} [${s.kind}]`;
    console.log(
      `  ${label.padEnd(36)} ${String(s.startMs).padStart(5)}-${String(s.endMs).padEnd(5)} ms  ${notes.join("; ")}`.trimEnd(),
    );
  }
}

export async function main(argv: string[]): Promise<number> {
  const tracers = [tracedRequest("001", false), tracedRequest("002", true)];
  tracers.forEach((t, i) => {
    console.log(`=== Trace ${i + 1}: trace id ${t.traceId} ===`);
    showTree(t);
    console.log();
  });

  console.log("=== One span as OTLP/JSON (the first chat span of trace 1) ===");
  console.log(JSON.stringify(encodeSpan(tracers[0].spans[2]), null, 2));
  console.log();

  const text = exportLines(tracers);
  const lines = text.split("\n").filter(Boolean);
  const problems = lines.flatMap(checkLine);
  console.log("=== The export ===");
  console.log(
    `${lines.length} lines, ${Buffer.byteLength(text)} bytes, sha256 ${sha256(text).slice(0, 16)}`,
  );
  console.log(
    `format checks: ${problems.length ? problems.join("; ") : "all passed"}`,
  );
  console.log();

  console.log(
    "=== Reading it back: what an observability backend computes ===",
  );
  const [priceIn, priceOut] = [1.0, 4.0]; // EXAMPLE prices per million tokens, not any provider's
  for (const line of lines) {
    const spans = spansOf(line);
    const root = spans.find((s) => s.parentSpanId === undefined) as JsonSpan;
    const chats = spans.filter(
      (s) => attr(s, "gen_ai.operation.name") === "chat",
    );
    const tools = spans.filter(
      (s) => attr(s, "gen_ai.operation.name") === "execute_tool",
    );
    const tokensIn = chats.reduce(
      (n, s) => n + (attr(s, "gen_ai.usage.input_tokens") as number),
      0,
    );
    const tokensOut = chats.reduce(
      (n, s) => n + (attr(s, "gen_ai.usage.output_tokens") as number),
      0,
    );
    const ms =
      (BigInt(root.endTimeUnixNano) -
        BigInt(root.startTimeUnixNano as string)) /
      1_000_000n;
    const failed = tools
      .filter((s) => s.status.code === STATUS_ERROR)
      .map((s) => attr(s, "gen_ai.tool.name"));
    const cost = (tokensIn / 1e6) * priceIn + (tokensOut / 1e6) * priceOut;
    console.log(
      `trace ${root.traceId.slice(0, 8)}: ${ms} ms, HTTP ${attr(root, "http.response.status_code")}, ` +
        `${chats.length} model calls, tokens in ${tokensIn} out ${tokensOut}, ` +
        `cost $${cost.toFixed(6)} at EXAMPLE prices, failed tools: ${failed.join(", ") || "none"}`,
    );
  }
  console.log();

  const out = argv.indexOf("--out");
  const send = argv.indexOf("--send");
  if (out >= 0) {
    writeFileSync(argv[out + 1], text, "utf8");
    console.log(`wrote ${argv[out + 1]}`);
  }
  if (send >= 0) {
    for (const line of lines) {
      const res = await fetch(argv[send + 1], {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: line,
      });
      console.log(`sent one trace to ${argv[send + 1]}: HTTP ${res.status}`);
    }
  }
  if (out < 0 && send < 0) {
    console.log(
      "pass --out traces.jsonl to write the file, or --send http://localhost:4318/v1/traces",
    );
  }
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = await main(process.argv.slice(2));
}
