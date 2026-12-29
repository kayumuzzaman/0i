/**
 * Live mode: one switch between the recordings and a free local model.
 *
 * Every lab and project from Chapter 10 on runs offline by default, from recorded
 * answers. Set `LIVE=1` and the same code asks a real model instead: any server that
 * speaks OpenAI's Chat Completions API, by default Ollama on this machine.
 *
 *   LIVE=1          ask a model instead of replaying a recording
 *   LIVE_BASE_URL   default http://localhost:11434/v1 (Ollama)
 *   LIVE_MODEL      default llama3.2
 *   LIVE_API_KEY    default "ollama" (Ollama ignores it; clients must send one)
 *   LIVE_TIMEOUT    default 120: seconds to wait for one answer
 *   LIVE_MAX_TOKENS default unset: a cap on the tokens of each answer
 *
 * The switch is `providerFromEnv()`. It returns Chapter 7's `Provider` contract either
 * way, so the code that calls it cannot tell which one it got:
 * - offline (`LIVE` unset): the recorded provider you pass in, unchanged;
 * - live (`LIVE=1`): a `LiveProvider` pointed at `LIVE_BASE_URL`.
 *
 * Two adapters put the same live model behind the seams the agent chapters use:
 * `LiveAgentProvider` (`generateNext`, like the shared `MockAgentProvider`) and
 * `LiveResponsesSeam` (`responses.create`). A seam that is synchronous offline (a
 * `generate(prompt)` that returns at once) uses `LiveProvider.chatSync`, which runs
 * the same request in a child Node process and waits for it.
 *
 * Tests stay offline: while vitest is running (`VITEST` is set), `LIVE=1` in the shell
 * is ignored, so a suite never calls a model by accident. Set `LIVE_IN_TESTS=1` as
 * well to override that on purpose.
 *
 * The HTTP is Node's own `fetch`: live mode adds no dependency.
 * The Python twin is `code/py/shared/live/__init__.py`.
 */
import { execFileSync } from "node:child_process";
import type {
  ChatChunk,
  ChatOptions,
  ChatResult,
  Message,
  Provider,
  StopReason,
  Tool,
  ToolCall,
} from "../../examples/07/contract.ts";
import {
  type AgentMessage,
  fromResponsesItems,
  type ResponsesItem,
  toResponsesItems,
} from "../agents/index.ts";

export const DEFAULT_BASE_URL = "http://localhost:11434/v1";
export const DEFAULT_MODEL = "llama3.2";
export const DEFAULT_API_KEY = "ollama";
export const DEFAULT_TIMEOUT_MS = 120_000;

/** What a recorded run says when it has no recording for a request. */
export const NO_RECORDING_HINT =
  "run with LIVE=1 against a local model (see Run the code)";

type Environment = Record<string, string | undefined>;
// biome-ignore lint/suspicious/noExplicitAny: wire JSON is checked field by field
type Json = Record<string, any>;

export type LiveConfig = { baseUrl: string; model: string; apiKey: string };

export class LiveError extends Error {
  override name = "LiveError";
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

/** True while a test runner is running this process (vitest, or pytest's twin). */
export function underTest(env?: Environment): boolean {
  if (env !== undefined) return false;
  return process.env.VITEST !== undefined;
}

/** `LIVE=1` and not inside a test run (unless `LIVE_IN_TESTS=1`). */
export function isLive(env?: Environment): boolean {
  const source = env ?? process.env;
  if (source.LIVE !== "1") return false;
  return !underTest(env) || source.LIVE_IN_TESTS === "1";
}

/** A positive number from the environment, `undefined` when unset or empty. */
function positive(source: Environment, name: string): number | undefined {
  const raw = source[name];
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0)
    throw new LiveError(
      `${name} must be a positive number, not ${JSON.stringify(raw)}`,
    );
  return value;
}

/**
 * Milliseconds to wait for one answer: `LIVE_TIMEOUT` (in seconds), else 120 s.
 * A small model on a laptop CPU can take longer than that for a long prompt.
 */
export function liveTimeoutMs(env?: Environment): number {
  const seconds = positive(env ?? process.env, "LIVE_TIMEOUT");
  return seconds === undefined
    ? DEFAULT_TIMEOUT_MS
    : Math.round(seconds * 1000);
}

/** `LIVE_MAX_TOKENS`: a cap on each answer's tokens, or `undefined` for no cap. */
export function liveMaxTokens(env?: Environment): number | undefined {
  const value = positive(env ?? process.env, "LIVE_MAX_TOKENS");
  return value === undefined ? undefined : Math.max(1, Math.trunc(value));
}

/** The endpoint, model and key a live run uses. */
export function liveConfig(env?: Environment): LiveConfig {
  const source = env ?? process.env;
  return {
    baseUrl: (source.LIVE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    model: source.LIVE_MODEL || DEFAULT_MODEL,
    apiKey: source.LIVE_API_KEY || DEFAULT_API_KEY,
  };
}

// ---------------------------------------------------------------- the live provider

function stopReason(finish: string): StopReason {
  const known: Record<string, StopReason> = {
    stop: "stop",
    length: "length",
    tool_calls: "tool_calls",
    content_filter: "content_filter",
  };
  return known[finish] ?? "error";
}

/** What one live request needs: the body, and the settings left out of it. */
export type LiveRequest = { body: Json; dropped: string[] };

/** The child process behind chatSync: one POST, its status and text on stdout. */
const SYNC_SCRIPT = `
let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", async () => {
  const r = JSON.parse(input);
  try {
    const res = await fetch(r.url, { method: "POST", headers: r.headers, body: r.body,
      signal: AbortSignal.timeout(r.timeout), redirect: "error" });
    process.stdout.write(JSON.stringify({ status: res.status, text: await res.text() }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ status: 0, text: String(e && e.cause ? e.cause : e) }));
  }
});`;

/**
 * Chapter 7's `Provider` over an OpenAI-compatible `/chat/completions`.
 *
 * One request per call, with `stream: false`: the answer arrives whole, and
 * `streamChat` yields it as one text chunk, the tool calls, then the one `done` chunk
 * the contract promises. Structured output is sent as `response_format` with a JSON
 * schema, and tools in the Chat Completions shape. `toolChoice` is not sent, because
 * Ollama's compatibility page lists it as unsupported; it is named in
 * `droppedSettings` instead.
 */
export class LiveProvider implements Provider {
  readonly id = "live";
  readonly supportsStructuredOutput = true;
  readonly supportsPromptCaching = false;
  readonly supportsTools = true;
  readonly baseUrl: string;
  /** Every request body sent, so a caller can see what the model was asked. */
  readonly requests: Json[] = [];

  constructor(
    baseUrl: string = DEFAULT_BASE_URL,
    readonly model: string = DEFAULT_MODEL,
    readonly apiKey: string = DEFAULT_API_KEY,
    readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    /** `LIVE_MAX_TOKENS`: no answer is longer, whatever the caller asked for. */
    readonly maxTokens?: number,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  /** Every alias means the one model the live run was started with. */
  getModelId(_alias: string): string {
    return this.model;
  }

  requestBody(messages: Json[], options: ChatOptions = {}): LiveRequest {
    const body: Json = { model: this.model, messages, stream: false };
    const dropped: string[] = [];
    if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens;
    const cap = this.maxTokens;
    if (cap !== undefined)
      body.max_tokens = Math.min(body.max_tokens ?? cap, cap);
    if (options.temperature !== undefined)
      body.temperature = options.temperature;
    if (options.topP !== undefined) body.top_p = options.topP;
    if (options.structuredOutput) {
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: options.structuredOutput.name,
          schema: options.structuredOutput.schema,
          strict: true,
        },
      };
    }
    if (options.tools?.length) {
      body.tools = options.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }
    for (const name of [
      "toolChoice",
      "reasoningEffort",
      "promptCacheKey",
      "previousResponseId",
    ] as const) {
      if (options[name] !== undefined) dropped.push(name);
    }
    if (options.model !== undefined && options.model !== this.model)
      dropped.push("model");
    return { body, dropped };
  }

  private headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      authorization: `Bearer ${this.apiKey}`,
    };
  }

  private unreachable(detail: string): LiveError {
    return new LiveError(
      `cannot reach the live model at ${this.baseUrl} (${detail}). Is Ollama running ` +
        `(ollama serve) and the model pulled (ollama pull ${this.model})?`,
    );
  }

  /** Turn an HTTP status and body text into the parsed answer, or throw. */
  private parse(status: number, text: string): Json {
    if (status < 200 || status >= 300) {
      throw new LiveError(
        `HTTP ${status} from ${this.baseUrl}: ${text.slice(0, 300)}`,
        status,
      );
    }
    let answer: unknown;
    try {
      answer = JSON.parse(text);
    } catch {
      throw new LiveError(
        `the live endpoint did not answer with JSON: ${text.slice(0, 200)}`,
      );
    }
    if (typeof answer !== "object" || answer === null || Array.isArray(answer))
      throw new LiveError("the live endpoint's answer is not a JSON object");
    return answer as Json;
  }

  /** POST one body and return the parsed answer. */
  async post(body: Json, signal?: AbortSignal): Promise<Json> {
    this.requests.push(body);
    const timeout = AbortSignal.timeout(this.timeoutMs);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: "error",
      });
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause ?? error;
      throw this.unreachable(String(cause));
    }
    return this.parse(response.status, await response.text());
  }

  /** The same POST, blocking until it answers (for seams that are synchronous). */
  postSync(body: Json): Json {
    this.requests.push(body);
    const input = JSON.stringify({
      url: `${this.baseUrl}/chat/completions`,
      headers: this.headers(),
      body: JSON.stringify(body),
      timeout: this.timeoutMs,
    });
    const out = execFileSync(process.execPath, ["-e", SYNC_SCRIPT], {
      input,
      encoding: "utf8",
      timeout: this.timeoutMs + 5_000,
    });
    const { status, text } = JSON.parse(out) as {
      status: number;
      text: string;
    };
    if (status === 0) throw this.unreachable(text);
    return this.parse(status, text);
  }

  /** Read a Chat Completions answer into a ChatResult. */
  result(answer: Json, dropped: string[]): ChatResult {
    if (answer.error)
      throw new LiveError(
        `the live model reported an error: ${JSON.stringify(answer.error).slice(0, 300)}`,
      );
    const choice = Array.isArray(answer.choices)
      ? answer.choices[0]
      : undefined;
    if (!choice) throw new LiveError("the live answer has no choices");
    const message: Json = choice.message ?? {};
    const toolCalls: ToolCall[] = (message.tool_calls ?? []).map(
      (raw: Json, index: number) => {
        const fn: Json = raw.function ?? {};
        const args = fn.arguments ?? "{}";
        return {
          id: String(raw.id || `call_${index}`),
          name: String(fn.name ?? ""),
          arguments: typeof args === "string" ? args : JSON.stringify(args),
        };
      },
    );
    const finish = String(choice.finish_reason ?? "");
    const usage: Json = answer.usage ?? {};
    return {
      text: message.content ?? "",
      toolCalls,
      stopReason: toolCalls.length ? "tool_calls" : stopReason(finish),
      providerStopReason: finish,
      usage: {
        inputTokens: Number(usage.prompt_tokens ?? 0),
        outputTokens: Number(usage.completion_tokens ?? 0),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      model: String(answer.model ?? this.model),
      droppedSettings: dropped,
    };
  }

  /** Send wire messages (any Chat Completions role) and return a ChatResult. */
  async complete(
    messages: Json[],
    options: ChatOptions = {},
  ): Promise<ChatResult> {
    const { body, dropped } = this.requestBody(messages, options);
    return this.result(await this.post(body, options.signal), dropped);
  }

  /** `complete`, blocking: for seams that are synchronous offline. */
  completeSync(messages: Json[], options: ChatOptions = {}): ChatResult {
    const { body, dropped } = this.requestBody(messages, options);
    return this.result(this.postSync(body), dropped);
  }

  async *streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const result = await this.complete(
      messages.map((m) => ({ ...m })),
      options,
    );
    if (result.text) yield { type: "text", text: result.text };
    for (const call of result.toolCalls) yield { type: "tool_call", ...call };
    yield { type: "done", result };
  }

  chat(messages: Message[], options: ChatOptions = {}): Promise<ChatResult> {
    return this.complete(
      messages.map((m) => ({ ...m })),
      options,
    );
  }

  chatSync(messages: Message[], options: ChatOptions = {}): ChatResult {
    return this.completeSync(
      messages.map((m) => ({ ...m })),
      options,
    );
  }
}

/** The live provider when live mode is on, else null. */
export function liveProvider(env?: Environment): LiveProvider | null {
  if (!isLive(env)) return null;
  const config = liveConfig(env);
  return new LiveProvider(
    config.baseUrl,
    config.model,
    config.apiKey,
    liveTimeoutMs(env),
    liveMaxTokens(env),
  );
}

/**
 * The switch: a live provider with `LIVE=1`, else the recorded one, unchanged, so
 * offline behaviour is exactly what it was before the switch existed. Offline with
 * nothing recorded is an error that says how to go live.
 */
export function providerFromEnv<P extends Provider>(
  recorded?: P,
  env?: Environment,
): P | LiveProvider {
  const live = liveProvider(env);
  if (live) return live;
  if (!recorded)
    throw new LiveError(
      `offline by default and nothing is recorded here: ${NO_RECORDING_HINT}`,
    );
  return recorded;
}

// ---------------------------------------------------------------- small helpers

/** Ask once and return the answer's text. */
export async function chatText(
  provider: Provider,
  prompt: string,
  system?: string,
  options: ChatOptions = {},
): Promise<string> {
  const messages: Message[] = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: prompt });
  return (await provider.chat(messages, options)).text;
}

/** Parse a JSON answer, allowing the Markdown fence small models often add. */
export function parseJsonReply(text: string): unknown {
  let body = text.trim();
  if (body.startsWith("```")) {
    const newline = body.indexOf("\n");
    body = newline === -1 ? "" : body.slice(newline + 1);
    const end = body.lastIndexOf("```");
    if (end !== -1) body = body.slice(0, end);
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new LiveError(
      `the live model did not answer with JSON: ${text.slice(0, 200)}`,
    );
  }
}

// ---------------------------------------------------------------- agent adapters

/** The shared agent layer's messages in Chat Completions' wire shape. */
export function toChatMessages(history: readonly AgentMessage[]): Json[] {
  return history.map((message) => {
    if (message.role === "tool" || message.toolResult) {
      const result = message.toolResult;
      let content = message.content;
      if (!content) {
        const value = result?.isError ? result.error : result?.result;
        content = typeof value === "string" ? value : JSON.stringify(value);
      }
      return { role: "tool", tool_call_id: result?.callId ?? "", content };
    }
    const entry: Json = { role: message.role, content: message.content ?? "" };
    if (message.toolCalls?.length) {
      entry.tool_calls = message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: {
          name: call.name,
          arguments:
            typeof call.arguments === "string"
              ? call.arguments
              : JSON.stringify(call.arguments),
        },
      }));
    }
    return entry;
  });
}

/** Tool definitions (shared, Responses-flat or Chat-nested) as contract Tools. */
function toolSpecs(tools: readonly Json[]): Tool[] {
  return tools.map((tool) => {
    const spec: Json = tool.function ?? tool;
    return {
      name: String(spec.name),
      description: String(spec.description ?? ""),
      parameters: spec.parameters ?? { type: "object", properties: {} },
    };
  });
}

/** A live model behind `generateNext`, the shared agent layer's seam. */
export class LiveAgentProvider {
  readonly tools: Tool[];
  constructor(
    readonly provider: LiveProvider,
    tools: readonly Json[] = [],
    readonly system?: string,
  ) {
    this.tools = toolSpecs(tools);
  }

  /** One request for the next turn, as the contract's ChatResult. */
  complete(history: readonly AgentMessage[]): Promise<ChatResult> {
    const wire = toChatMessages(history);
    if (this.system && !wire.some((m) => m.role === "system"))
      wire.unshift({ role: "system", content: this.system });
    return this.provider.complete(
      wire,
      this.tools.length ? { tools: this.tools } : {},
    );
  }

  async generateNext(history: readonly AgentMessage[]): Promise<AgentMessage> {
    return this.toMessage(await this.complete(history));
  }

  /** A ChatResult as the shared agent layer's assistant message. */
  toMessage(result: ChatResult): AgentMessage {
    const reply: AgentMessage = { role: "assistant", content: result.text };
    if (result.toolCalls.length)
      reply.toolCalls = result.toolCalls.map((c) => ({
        id: c.id,
        name: c.name,
        arguments: c.arguments,
      }));
    return reply;
  }

  reset(): void {
    // Nothing to rewind: a live model has no script.
  }
}

/** `generateNext` from a live model with `LIVE=1`, else `recorded`. */
export function agentProviderFromEnv<R>(
  recorded: R,
  tools: readonly Json[] = [],
  system?: string,
  env?: Environment,
): R | LiveAgentProvider {
  const live = liveProvider(env);
  return live ? new LiveAgentProvider(live, tools, system) : recorded;
}

/** A Responses-style answer, with the token counts the live server reported. */
export type LiveResponse = {
  output: ResponsesItem[];
  inputTokens: number;
  outputTokens: number;
};

/**
 * A live model behind `responses.create(params)`, the Responses-shaped seam. The
 * params' input items become Chat Completions messages, and the model's answer
 * comes back as Responses output items (`message` and `function_call`), so a loop
 * written against the Responses seam runs unchanged.
 */
export class LiveResponsesSeam {
  readonly calls: Json[] = [];
  readonly responses = {
    create: (params: Json): Promise<LiveResponse> => this.create(params),
  };
  constructor(
    readonly provider: LiveProvider,
    readonly system?: string,
  ) {}

  async create(params: Json): Promise<LiveResponse> {
    this.calls.push(params);
    const input = params.input ?? [];
    const items: ResponsesItem[] =
      typeof input === "string"
        ? [{ type: "message", role: "user", content: input }]
        : // Some seams pass plain { role, content } messages as the input.
          (input as Json[]).map(
            (item) =>
              (item.type
                ? item
                : { ...item, type: "message" }) as ResponsesItem,
          );
    const history = fromResponsesItems(items);
    const agent = new LiveAgentProvider(
      this.provider,
      params.tools ?? [],
      this.system,
    );
    const result = await agent.complete(history);
    return {
      output: toResponsesItems([agent.toMessage(result)]),
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    };
  }
}

/** `responses.create` from a live model with `LIVE=1`, else `recorded`. */
export function responsesSeamFromEnv<R>(
  recorded: R,
  system?: string,
  env?: Environment,
): R | LiveResponsesSeam {
  const live = liveProvider(env);
  return live ? new LiveResponsesSeam(live, system) : recorded;
}
