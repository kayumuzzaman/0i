/**
 * Lab 07 starter, steps 2 to 4 and 6: the provider layer by hand, plus LangChain.
 * Implement the functions marked step 2, 3, 4 and the LangChain step 6. The
 * OpenAI-compatible builder and translator are finished: read them first.
 *
 * Each API gets two small pieces that the SDK step (sdk.ts) reuses unchanged:
 * - a request builder: messages + options -> the API's JSON body, the pinned model and
 *   the dropped settings (and it throws for options the provider cannot honour);
 * - a translator: feed it each parsed event object, it returns the common chunks; at the
 *   end, finish() returns the one "done" chunk.
 * The by-hand providers below add only transport: POST, status check, SSE parsing.
 */
import {
  acceptedSettings,
  apiKey,
  type ChatChunk,
  type ChatOptions,
  type ChatResult,
  collect,
  commonStop,
  emptyUsage,
  type LangChainLike,
  type Message,
  type Provider,
  ProviderError,
  parseSse,
  readAll,
  resolveModel,
  type StopReason,
  type Transport,
  transportFromEnv,
  type Usage,
} from "./chatkit.ts";

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON events are checked field by field
export type Json = Record<string, any>;

/**
 * transport: recordedTransport(...) offline; left out, it needs LIVE=1.
 * apiKey: left out with a recorded transport, a placeholder is sent; live, it is read
 *   from the provider's environment variable.
 * store: keep responses on the provider's servers so a later turn can chain to them
 *   (OpenAI, Gemini). Off by default: nothing is kept unless you opt in.
 */
export type Init = {
  transport?: Transport;
  apiKey?: string;
  baseUrl?: string;
  store?: boolean;
};

export type Built = { body: Json; model: string; dropped: string[] };

export interface Translator {
  feed(event: Json | "[DONE]"): ChatChunk[];
  finish(): ChatChunk;
}

function todo(step: string): never {
  throw new Error(`not implemented yet: Lab 07 ${step}`);
}

/** POST, fail loudly on a non-2xx status, and yield parsed JSON events. */
async function* events(
  transport: Transport,
  url: string,
  headers: Record<string, string>,
  body: Json,
  signal?: AbortSignal,
): AsyncIterable<Json | "[DONE]"> {
  const response = await transport({
    url,
    headers,
    body,
    ...(signal ? { signal } : {}),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new ProviderError(
      `HTTP ${response.status}: ${(await readAll(response.body)).slice(0, 300)}`,
      response.status,
      "http_error",
    );
  }
  for await (const sse of parseSse(response.body)) {
    yield sse.data === "[DONE]" ? "[DONE]" : (JSON.parse(sse.data) as Json);
  }
}

function _split(messages: Message[]): { system: string; turns: Message[] } {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  return { system, turns: messages.filter((m) => m.role !== "system") };
}

function refuse(
  provider: string,
  options: ChatOptions,
  can: { schema: boolean; tools: boolean },
) {
  if (options.structuredOutput && !can.schema) {
    throw new Error(
      `${provider}: structured output is not supported by this provider`,
    );
  }
  if ((options.tools?.length || options.toolChoice) && !can.tools) {
    throw new Error(`${provider}: tools are not supported by this provider`);
  }
}

function result(
  provider: string,
  stop: string,
  usage: Usage,
  model: string,
  dropped: string[],
  responseId: string | undefined,
  override?: StopReason,
): ChatChunk {
  const done: ChatResult = {
    text: "",
    toolCalls: [],
    stopReason: override ?? commonStop(provider, stop),
    providerStopReason: stop,
    usage,
    model,
    droppedSettings: dropped,
  };
  if (responseId !== undefined) done.responseId = responseId;
  return { type: "done", result: done };
}

// ---------------------------------------------------------------- Claude Messages

// The Messages API keeps no conversation: name previousResponseId in dropped when the
// caller gives one, as compatibleRequest does below.
export function anthropicRequest(
  _messages: Message[],
  _options: ChatOptions,
): Built {
  return todo("step 2: anthropicRequest");
}

export function anthropicTranslator(
  _model: string,
  _dropped: string[],
): Translator {
  return todo("step 2: anthropicTranslator");
}

// ---------------------------------------------------------------- OpenAI Responses

export function openaiRequest(
  _messages: Message[],
  _options: ChatOptions,
  _store = false,
): Built {
  return todo("step 3: openaiRequest");
}

export function openaiTranslator(
  _model: string,
  _dropped: string[],
): Translator {
  return todo("step 3: openaiTranslator");
}

// ---------------------------------------------------------------- Gemini Interactions

export function geminiRequest(
  _messages: Message[],
  _options: ChatOptions,
  _store = false,
): Built {
  return todo("step 4: geminiRequest");
}

export function geminiTranslator(
  _model: string,
  _dropped: string[],
): Translator {
  return todo("step 4: geminiTranslator");
}

// ---------------------------------------------------------------- OpenAI-compatible

export function compatibleRequest(
  messages: Message[],
  options: ChatOptions,
  model: string,
): Built {
  // Ollama documents tools but not tool_choice, and the streamed tool-call delta format
  // was not checked: refuse tools rather than half-support them.
  refuse("compatible", options, { schema: false, tools: false });
  const settings = acceptedSettings(model, options);
  // include_usage adds a last chunk with empty choices and the usage counts.
  const body: Json = {
    model,
    stream: true,
    stream_options: { include_usage: true },
    messages,
  };
  if (options.maxTokens) body.max_tokens = options.maxTokens;
  if (settings.temperature !== undefined)
    body.temperature = settings.temperature;
  if (settings.topP !== undefined) body.top_p = settings.topP;
  // Neither is sent: Chat Completions takes the whole history each time, and not every
  // compatible server knows a cache key.
  const unsent = (["promptCacheKey", "previousResponseId"] as const).filter(
    (name) => options[name],
  );
  return { body, model, dropped: [...settings.dropped, ...unsent] };
}

export function compatibleTranslator(
  model: string,
  dropped: string[],
): Translator {
  const usage = emptyUsage();
  let stop = "";
  return {
    feed(data) {
      if (data === "[DONE]") return [];
      if (data.usage) {
        usage.inputTokens = data.usage.prompt_tokens ?? 0;
        usage.outputTokens = data.usage.completion_tokens ?? 0;
      }
      const choice = data.choices?.[0];
      if (choice?.finish_reason) stop = choice.finish_reason;
      if (choice?.delta?.content)
        return [{ type: "text", text: choice.delta.content }];
      return [];
    },
    finish: () => result("compatible", stop, usage, model, dropped, undefined),
  };
}

// ---------------------------------------------------------------- the by-hand providers

abstract class Base implements Provider {
  abstract id: string;
  abstract supportsStructuredOutput: boolean;
  abstract supportsPromptCaching: boolean;
  abstract supportsTools: boolean;
  protected readonly transport: Transport;
  constructor(protected readonly init: Init = {}) {
    this.transport = init.transport ?? transportFromEnv();
  }
  getModelId(alias: string): string {
    return resolveModel(this.id, alias);
  }
  abstract streamChat(
    messages: Message[],
    options?: ChatOptions,
  ): AsyncIterable<ChatChunk>;
  chat(messages: Message[], options: ChatOptions = {}): Promise<ChatResult> {
    return collect(this.streamChat(messages, options));
  }
  /** Never read the environment for a recorded run: send a placeholder instead. */
  protected key(name: string): string {
    if (this.init.apiKey) return this.init.apiKey;
    return this.init.transport ? "recorded-placeholder" : apiKey(name);
  }
  protected async *run(
    url: string,
    headers: Record<string, string>,
    built: Built,
    translator: Translator,
    signal?: AbortSignal,
  ): AsyncIterable<ChatChunk> {
    for await (const data of events(
      this.transport,
      url,
      headers,
      built.body,
      signal,
    )) {
      yield* translator.feed(data);
    }
    yield translator.finish();
  }
}

export class AnthropicProvider extends Base {
  id = "anthropic";
  supportsStructuredOutput = true;
  supportsPromptCaching = true;
  supportsTools = true;

  streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const built = anthropicRequest(messages, options);
    const headers = {
      "x-api-key": this.key("ANTHROPIC_API_KEY"),
      "anthropic-version": "2026-10-21",
    };
    const translator = anthropicTranslator(built.model, built.dropped);
    return this.run(
      "https://api.anthropic.com/v1/messages",
      headers,
      built,
      translator,
      options.signal,
    );
  }
}

export class OpenAIProvider extends Base {
  id = "openai";
  supportsStructuredOutput = true;
  supportsPromptCaching = true;
  supportsTools = true;

  streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const built = openaiRequest(messages, options, this.init.store ?? false);
    const headers = { authorization: `Bearer ${this.key("OPENAI_API_KEY")}` };
    const url = `${this.init.baseUrl ?? "https://api.openai.com/v1"}/responses`;
    return this.run(
      url,
      headers,
      built,
      openaiTranslator(built.model, built.dropped),
      options.signal,
    );
  }
}

export class GeminiProvider extends Base {
  id = "gemini";
  supportsStructuredOutput = false;
  supportsPromptCaching = true; // implicit: nothing to send
  supportsTools = false;

  streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const built = geminiRequest(messages, options, this.init.store ?? false);
    const headers = { "x-goog-api-key": this.key("GEMINI_API_KEY") };
    const url = "https://generativelanguage.googleapis.com/v1beta/interactions";
    return this.run(
      url,
      headers,
      built,
      geminiTranslator(built.model, built.dropped),
      options.signal,
    );
  }
}

/** Any server that speaks OpenAI Chat Completions: Ollama, vLLM, OpenRouter, ... */
export class CompatibleProvider extends Base {
  id = "compatible";
  supportsStructuredOutput = false;
  supportsPromptCaching = false;
  supportsTools = false;

  override getModelId(alias: string): string {
    // An open model server hosts whatever you pulled: unknown IDs pass through.
    try {
      return resolveModel(this.id, alias);
    } catch {
      return alias;
    }
  }

  streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const built = compatibleRequest(
      messages,
      options,
      this.getModelId(options.model ?? "default"),
    );
    // Ollama ignores the key but client libraries insist on one.
    const headers = { authorization: `Bearer ${this.init.apiKey ?? "ollama"}` };
    const url = `${this.init.baseUrl ?? "http://localhost:11434/v1"}/chat/completions`;
    return this.run(
      url,
      headers,
      built,
      compatibleTranslator(built.model, built.dropped),
      options.signal,
    );
  }
}

// ---------------------------------------------------------------- LangChain

/** finish_reason / stop_reason values from LangChain provider packages, lower-cased. */
const _LANGCHAIN_STOPS: Record<string, StopReason> = {
  end_turn: "stop",
  stop_sequence: "stop",
  stop: "stop",
  max_tokens: "length",
  length: "length",
  tool_use: "tool_calls",
  tool_calls: "tool_calls",
  refusal: "content_filter",
  content_filter: "content_filter",
  // Gemini's FinishReason values, as langchain-google reports them.
  safety: "content_filter",
  recitation: "content_filter",
  blocklist: "content_filter",
  prohibited_content: "content_filter",
  spii: "content_filter",
};

/** Wrap any LangChain chat model so it looks like every other Provider. */
export class LangChainProvider implements Provider {
  supportsStructuredOutput = false; // use the model's withStructuredOutput instead
  supportsPromptCaching = false;
  supportsTools = false; // use the model's bindTools instead
  constructor(
    private readonly model: LangChainLike,
    readonly id = "langchain",
    private readonly modelId = "langchain-model",
  ) {}

  getModelId(alias: string): string {
    if (alias !== "default")
      throw new Error("a LangChain model is chosen when you build it");
    return this.modelId;
  }

  // Step 6: pass role/content pairs to await this.model.stream(...), yield each chunk's
  // text, map response_metadata stop_reason/finish_reason with LANGCHAIN_STOPS, and add
  // up usage_metadata. Refuse structuredOutput and tools first. Pass on the signal, and
  // name every other setting that the caller gave in droppedSettings: the built model has
  // its own. A model that is "default" or this.modelId is not dropped.
  streamChat(
    _messages: Message[],
    _options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    void this.model;
    return todo("step 6: LangChainProvider.streamChat");
  }

  chat(messages: Message[], options: ChatOptions = {}): Promise<ChatResult> {
    return collect(this.streamChat(messages, options));
  }
}
