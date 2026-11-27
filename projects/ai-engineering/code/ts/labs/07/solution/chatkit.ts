/**
 * chatkit: the plumbing every provider in Lab 07 shares. Do not edit it in the lab;
 * the starter and solution folders hold identical copies.
 *
 * - the contract types (from examples/07/contract.ts)
 * - a server-sent-events (SSE) parser that copes with any network chunking
 * - transports: a recorded one (offline, the default) and a live one (LIVE=1 only),
 *   plus recordedFetch, the same recordings behind an official SDK's `fetch` hook
 * - the model table: pinned IDs, app aliases, and which settings each model accepts
 * - the stop-reason tables that translate each API's values into one common set
 *
 * Recording format (assets/data/chapter07-stream-formats.js, shared with the page):
 *   window.CH7_STREAMS = { provenance, prompt, streams: { NAME: { label, request?,
 *     events: [{ event: string | null, data: object | "[DONE]" }] } } };
 * A NAME starts with the provider it belongs to (anthropic-, openai-, gemini-,
 * compatible-); a recorded transport refuses a request to another provider's host.
 */
import { readFileSync } from "node:fs";
import type {
  ChatChunk,
  ChatOptions,
  ChatResult,
  StopReason,
  ToolCall,
} from "../../../examples/07/contract.ts";

export type * from "../../../examples/07/contract.ts";

export class ProviderError extends Error {
  override name = "ProviderError";
  constructor(
    message: string,
    /** The HTTP status, or 200 when the error arrived inside a stream. */
    readonly status: number,
    /** The provider's error type, such as "overloaded_error" or "rate_limit_error". */
    readonly type: string,
  ) {
    super(message);
  }
}

// #region sse
export type SseEvent = { event: string | null; data: string };

/** Turn text chunks, split anywhere, into SSE events. A blank line ends an event. */
export async function* parseSse(
  chunks: AsyncIterable<string>,
): AsyncIterable<SseEvent> {
  let buffer = "";
  let event: string | null = null;
  let data: string[] = [];
  for await (const chunk of chunks) {
    buffer += chunk;
    let newline = buffer.search(/\r\n|\r|\n/);
    while (newline !== -1) {
      // A "\r" at the very end may be half of a "\r\n" split across chunks: wait.
      if (buffer[newline] === "\r" && newline === buffer.length - 1) break;
      const line = buffer.slice(0, newline);
      const width = buffer.startsWith("\r\n", newline) ? 2 : 1;
      buffer = buffer.slice(newline + width);
      if (line === "") {
        if (data.length > 0) yield { event, data: data.join("\n") };
        event = null;
        data = [];
      } else if (!line.startsWith(":")) {
        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        let value = colon === -1 ? "" : line.slice(colon + 1);
        if (value.startsWith(" ")) value = value.slice(1);
        if (field === "event") event = value;
        else if (field === "data") data.push(value);
      }
      newline = buffer.search(/\r\n|\r|\n/);
    }
  }
  if (data.length > 0) yield { event, data: data.join("\n") };
}
// #endregion sse

// ---------------------------------------------------------------- transports

export type HttpRequest = {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  /** Abort the request and the body read (ChatOptions.signal). */
  signal?: AbortSignal;
};
export type HttpResponse = {
  status: number;
  headers: Record<string, string>;
  body: AsyncIterable<string>;
};
export type Transport = (request: HttpRequest) => Promise<HttpResponse>;
type Environment = Record<string, string | undefined>;

/** The only code path that touches the network. Providers use it only when LIVE=1. */
export const liveTransport: Transport = async (request) => {
  const timeout = AbortSignal.timeout(120_000);
  const response = await fetch(request.url, {
    method: "POST",
    headers: { "content-type": "application/json", ...request.headers },
    body: JSON.stringify(request.body),
    signal: request.signal
      ? AbortSignal.any([request.signal, timeout])
      : timeout,
    redirect: "error",
  });
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  async function* text(): AsyncIterable<string> {
    if (!response.body) return;
    const decoder = new TextDecoder();
    for await (const bytes of response.body) {
      yield decoder.decode(bytes, { stream: true });
    }
    yield decoder.decode();
  }
  return { status: response.status, headers, body: text() };
};

export function transportFromEnv(env: Environment = process.env): Transport {
  if (env.LIVE !== "1") {
    throw new Error(
      "offline by default: pass recordedTransport(...) or set LIVE=1 with a key",
    );
  }
  return liveTransport;
}

/** Read an API key for a live run; never needed offline. */
export function apiKey(name: string, env: Environment = process.env): string {
  const value = env[name];
  if (!value) throw new Error(`set ${name} for a live run`);
  return value;
}

/** Collect a whole (error) body as text. */
export async function readAll(body: AsyncIterable<string>): Promise<string> {
  let text = "";
  for await (const chunk of body) text += chunk;
  return text;
}

// ---------------------------------------------------------------- recordings

export type RecordedEvent = { event: string | null; data: unknown };
export type Recording = { label: string; events: RecordedEvent[] };
type StreamFile = {
  provenance: string;
  prompt: string;
  streams: Record<string, Recording>;
};

/**
 * The recordings live in one file that also feeds the chapter's stream viewer, so it is
 * a classic script (`window.CH7_STREAMS = {...};`). Strip the assignment to get JSON.
 */
const STREAM_FILE = new URL(
  "../../../../../assets/data/chapter07-stream-formats.js",
  import.meta.url,
);
const PREFIX = "window.CH7_STREAMS = ";

export function loadStreams(): StreamFile {
  const source = readFileSync(STREAM_FILE, "utf8").trim();
  if (!source.startsWith(PREFIX) || !source.endsWith(";")) {
    throw new Error("chapter07-stream-formats.js has an unexpected shape");
  }
  return JSON.parse(source.slice(PREFIX.length, -1)) as StreamFile;
}

export const STREAMS = loadStreams();

/** Serialise recorded events back into SSE text, exactly as a server would send it. */
export function toSse(events: RecordedEvent[]): string {
  return events
    .map((e) => {
      const data = typeof e.data === "string" ? e.data : JSON.stringify(e.data);
      return `${e.event === null ? "" : `event: ${e.event}\n`}data: ${data}\n\n`;
    })
    .join("");
}

const HOSTS: Record<string, string> = {
  anthropic: "api.anthropic.com",
  openai: "api.openai.com",
  gemini: "generativelanguage.googleapis.com",
};

export type RecordedTransport = Transport & { requests: HttpRequest[] };

/**
 * Replay named recordings, one per request, repeating the last. The body arrives in
 * awkward 7-character pieces so the SSE parser must buffer across chunk boundaries,
 * as it must on a real network. Every request is kept in `.requests` for inspection.
 * An aborted signal stops the replay with the signal's reason, like a real fetch.
 */
export function recordedTransport(...names: string[]): RecordedTransport {
  if (names.length === 0) throw new Error("name at least one recording");
  for (const name of names) {
    if (!STREAMS.streams[name]) throw new Error(`no recording named ${name}`);
  }
  const requests: HttpRequest[] = [];
  const transport = async (request: HttpRequest): Promise<HttpResponse> => {
    request.signal?.throwIfAborted();
    const name = names[Math.min(requests.length, names.length - 1)] as string;
    const host = HOSTS[name.split("-")[0] as string];
    if (host && new URL(request.url).host !== host) {
      throw new Error(`recording ${name} is for ${host}, not ${request.url}`);
    }
    const { signal, ...kept } = request;
    requests.push({ ...structuredClone(kept), ...(signal ? { signal } : {}) });
    const text = toSse((STREAMS.streams[name] as Recording).events);
    async function* pieces(): AsyncIterable<string> {
      for (let i = 0; i < text.length; i += 7) {
        signal?.throwIfAborted();
        yield text.slice(i, i + 7);
      }
    }
    return {
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: pieces(),
    };
  };
  return Object.assign(transport, { requests });
}

export type RecordedFetch = typeof fetch & { requests: HttpRequest[] };

/**
 * The same recordings behind the `fetch` hook every official TypeScript SDK accepts
 * (`new Anthropic({ fetch })`, `new OpenAI({ fetch })`,
 * `new GoogleGenAI({ httpOptions: { fetch } })`). The SDK builds the request, adds its
 * own headers and parses the stream; nothing reaches the network.
 */
export function recordedFetch(...names: string[]): RecordedFetch {
  const transport = recordedTransport(...names);
  const replay = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      headers[key] = value;
    });
    const text = await request.text();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    const response = await transport({ url: request.url, headers, body });
    const encoder = new TextEncoder();
    const iterator = response.body[Symbol.asyncIterator]();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await iterator.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      },
    });
    return new Response(stream, {
      status: response.status,
      headers: response.headers,
    });
  };
  return Object.assign(replay as typeof fetch, {
    requests: transport.requests,
  });
}

// ---------------------------------------------------------------- models and settings

// #region models
export type ModelProfile = {
  provider: string;
  /** Accepts temperature and top_p. When the docs say to omit them, this is false. */
  sampling: boolean;
  /** Accepts a reasoning-effort setting. */
  effort: boolean;
  /** Accepts a forced tool choice ("required" or a named tool). */
  forcedTools: boolean;
};

/** Pinned IDs from each provider's documentation, checked 19 Nov 2026 (see Sources). */
export const MODELS: Record<string, ModelProfile> = {
  // Claude: anthropic-version 2026-10-21 rejects temperature, top_p and top_k.
  // Opus 5.5 rejects forced tool use with a 400; Haiku 5.5 accepts it.
  "claude-opus-5-5": {
    provider: "anthropic",
    sampling: false,
    effort: true,
    forcedTools: false,
  },
  "claude-haiku-5-5": {
    provider: "anthropic",
    sampling: false,
    effort: true,
    forcedTools: true,
  },
  // OpenAI: the GPT-6.2 guide says to omit temperature and top_p. Luna's guidance was
  // not checked, so it is treated the same way: leaving a setting out is always safe.
  "gpt-6.2-astra": {
    provider: "openai",
    sampling: false,
    effort: true,
    forcedTools: true,
  },
  "gpt-6-luna": {
    provider: "openai",
    sampling: false,
    effort: true,
    forcedTools: true,
  },
  // Gemini: remove temperature, top_p and top_k for Gemini 4 and 3.6+ models.
  "gemini-4-hydrogen": {
    provider: "gemini",
    sampling: false,
    effort: true,
    forcedTools: false,
  },
  "gemini-3.6-flash": {
    provider: "gemini",
    sampling: false,
    effort: true,
    forcedTools: false,
  },
  // A small local model through Ollama's OpenAI-compatible endpoint (Chapter 5's pin).
  "llama3.2:1b": {
    provider: "compatible",
    sampling: true,
    effort: false,
    forcedTools: false,
  },
};

/** App aliases: one place to move every caller to a new pinned version. */
export const ALIASES: Record<string, Record<string, string>> = {
  anthropic: { default: "claude-opus-5-5", small: "claude-haiku-5-5" },
  openai: { default: "gpt-6.2-astra", small: "gpt-6-luna" },
  gemini: { default: "gemini-4-hydrogen", small: "gemini-3.6-flash" },
  compatible: { default: "llama3.2:1b", small: "llama3.2:1b" },
};

export function resolveModel(provider: string, alias: string): string {
  const pinned = ALIASES[provider]?.[alias];
  if (pinned) return pinned;
  if (MODELS[alias]?.provider === provider) return alias;
  throw new Error(
    `unknown model ${JSON.stringify(alias)} for ${provider}: use an alias or add a pinned ID to MODELS`,
  );
}

export type Settings = {
  temperature?: number;
  topP?: number;
  reasoningEffort?: string;
  dropped: string[];
};

/** Keep only the settings this model accepts; name the rest instead of sending a 400. */
export function acceptedSettings(
  model: string,
  options: ChatOptions,
): Settings {
  const profile = MODELS[model] ?? {
    provider: "unknown",
    sampling: false,
    effort: false,
    forcedTools: false,
  };
  const out: Settings = { dropped: [] };
  for (const key of ["temperature", "topP"] as const) {
    if (options[key] === undefined) continue;
    if (profile.sampling) out[key] = options[key];
    else out.dropped.push(key);
  }
  if (options.reasoningEffort !== undefined) {
    if (profile.effort) out.reasoningEffort = options.reasoningEffort;
    else out.dropped.push("reasoningEffort");
  }
  return out;
}

/** A forced tool choice is an instruction, not a hint: refuse it rather than drop it. */
export function checkToolChoice(model: string, options: ChatOptions): void {
  const choice = options.toolChoice;
  const forced = choice === "required" || typeof choice === "object";
  if (forced && !MODELS[model]?.forcedTools) {
    throw new Error(
      `${model} does not accept a forced tool choice; use "auto"`,
    );
  }
  if (choice !== undefined && !options.tools?.length) {
    throw new Error("toolChoice needs tools");
  }
}
// #endregion models

// ---------------------------------------------------------------- stop reasons

// #region stops
export const STOP_REASONS: Record<string, Record<string, StopReason>> = {
  anthropic: {
    end_turn: "stop",
    stop_sequence: "stop",
    max_tokens: "length",
    model_context_window_exceeded: "length",
    tool_use: "tool_calls",
    refusal: "content_filter",
    pause_turn: "error", // a server-tool loop paused: this layer does not resume it
  },
  openai: {
    completed: "stop",
    max_output_tokens: "length",
    content_filter: "content_filter",
    failed: "error",
  },
  gemini: {
    completed: "stop",
    incomplete: "length",
    requires_action: "tool_calls",
    failed: "error",
    cancelled: "error",
  },
  compatible: {
    stop: "stop",
    length: "length",
    tool_calls: "tool_calls",
    content_filter: "content_filter",
  },
};

/** Unknown values become "error": never guess that an unfamiliar state is a success. */
export function commonStop(provider: string, value: string): StopReason {
  return STOP_REASONS[provider]?.[value] ?? "error";
}
// #endregion stops

export function emptyUsage() {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
}

/** chat() is streamChat() collected: text joined, tool calls listed, the final result kept. */
export async function collect(
  chunks: AsyncIterable<ChatChunk>,
): Promise<ChatResult> {
  let text = "";
  const toolCalls: ToolCall[] = [];
  for await (const chunk of chunks) {
    if (chunk.type === "text") text += chunk.text;
    else if (chunk.type === "tool_call") {
      toolCalls.push({
        id: chunk.id,
        name: chunk.name,
        arguments: chunk.arguments,
      });
    } else return { ...chunk.result, text, toolCalls };
  }
  throw new Error("stream ended without a final chunk");
}

// ---------------------------------------------------------------- LangChain's shape

/** The part of an AIMessageChunk this layer reads. */
export type LangChainChunk = {
  text: string;
  response_metadata?: Record<string, unknown>;
  usage_metadata?: { input_tokens: number; output_tokens: number };
};
/** Any LangChain chat model: its stream() resolves to an async iterable of chunks. */
export type LangChainLike = {
  stream(
    input: { role: string; content: string }[],
    options?: { signal?: AbortSignal },
  ): Promise<AsyncIterable<LangChainChunk>>;
};
