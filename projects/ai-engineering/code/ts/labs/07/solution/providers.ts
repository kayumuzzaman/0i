/**
 * Lab 07 solution, steps 2 to 4 and 6: the provider layer by hand, plus LangChain.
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
  checkToolChoice,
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

function split(messages: Message[]): { system: string; turns: Message[] } {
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

// #region anthropic-build
export function anthropicRequest(
  messages: Message[],
  options: ChatOptions,
): Built {
  const model = resolveModel("anthropic", options.model ?? "default");
  checkToolChoice(model, options);
  const settings = acceptedSettings(model, options);
  const { system, turns } = split(messages);
  const body: Json = {
    model,
    max_tokens: options.maxTokens ?? 1024,
    stream: true,
    messages: turns,
  };
  if (system) body.system = system;
  const config: Json = {};
  if (settings.reasoningEffort) config.effort = settings.reasoningEffort;
  if (options.structuredOutput) {
    config.format = {
      type: "json_schema",
      schema: options.structuredOutput.schema,
    };
  }
  if (Object.keys(config).length > 0) body.output_config = config;
  if (options.tools?.length) {
    body.tools = options.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));
  }
  const choice = options.toolChoice;
  if (choice !== undefined) {
    body.tool_choice =
      choice === "required"
        ? { type: "any" }
        : typeof choice === "object"
          ? { type: "tool", name: choice.name }
          : { type: choice };
  }
  // Automatic caching: one top-level marker; the API places and moves the breakpoint.
  if (options.promptCacheKey) body.cache_control = { type: "ephemeral" };
  // The Messages API keeps no conversation, so it has no field for an earlier response.
  const dropped = options.previousResponseId
    ? [...settings.dropped, "previousResponseId"]
    : settings.dropped;
  return { body, model, dropped };
}
// #endregion anthropic-build

// #region anthropic-translate
export function anthropicTranslator(
  model: string,
  dropped: string[],
): Translator {
  const usage = emptyUsage();
  const tools = new Map<
    number,
    { id: string; name: string; arguments: string }
  >();
  let id: string | undefined;
  let stop = "";
  return {
    feed(data) {
      if (data === "[DONE]") return [];
      if (data.type === "message_start") {
        id = data.message.id;
        const u = data.message.usage;
        usage.cacheReadTokens = u.cache_read_input_tokens ?? 0;
        usage.cacheWriteTokens = u.cache_creation_input_tokens ?? 0;
        // input_tokens counts only what follows the last cache breakpoint.
        usage.inputTokens =
          u.input_tokens + usage.cacheReadTokens + usage.cacheWriteTokens;
      } else if (
        data.type === "content_block_start" &&
        data.content_block.type === "tool_use"
      ) {
        tools.set(data.index, {
          id: data.content_block.id,
          name: data.content_block.name,
          arguments: "",
        });
      } else if (data.type === "content_block_delta") {
        if (data.delta.type === "text_delta")
          return [{ type: "text", text: data.delta.text }];
        const tool = tools.get(data.index);
        if (tool && data.delta.type === "input_json_delta")
          tool.arguments += data.delta.partial_json;
      } else if (data.type === "content_block_stop" && tools.has(data.index)) {
        // A cut-off call closes its block too: run it only if the stop reason is tool_use.
        const tool = tools.get(data.index) as {
          id: string;
          name: string;
          arguments: string;
        };
        tools.delete(data.index);
        return [
          { type: "tool_call", ...tool, arguments: tool.arguments || "{}" },
        ];
      } else if (data.type === "message_delta") {
        stop = data.delta.stop_reason ?? stop;
        usage.outputTokens = data.usage.output_tokens; // cumulative, not a delta
      } else if (data.type === "error") {
        throw new ProviderError(data.error.message, 200, data.error.type);
      }
      // ping, thinking blocks and unknown event types are ignored on purpose.
      return [];
    },
    finish: () => result("anthropic", stop, usage, model, dropped, id),
  };
}
// #endregion anthropic-translate

// ---------------------------------------------------------------- OpenAI Responses

export function openaiRequest(
  messages: Message[],
  options: ChatOptions,
  store = false,
): Built {
  const model = resolveModel("openai", options.model ?? "default");
  checkToolChoice(model, options);
  const settings = acceptedSettings(model, options);
  const { system, turns } = split(messages);
  const body: Json = {
    model,
    stream: true,
    // previous_response_id only works if the earlier response was stored.
    store,
    // With server-side state, send only the new turn: the server has the rest.
    input: options.previousResponseId ? turns.slice(-1) : turns,
  };
  if (system) body.instructions = system; // instructions never carry over: resend each time
  if (options.previousResponseId)
    body.previous_response_id = options.previousResponseId;
  if (options.maxTokens) body.max_output_tokens = options.maxTokens;
  if (settings.temperature !== undefined)
    body.temperature = settings.temperature;
  if (settings.topP !== undefined) body.top_p = settings.topP;
  if (settings.reasoningEffort)
    body.reasoning = { effort: settings.reasoningEffort };
  if (options.structuredOutput) {
    body.text = {
      format: {
        type: "json_schema",
        name: options.structuredOutput.name,
        schema: options.structuredOutput.schema,
        strict: true,
      },
    };
  }
  if (options.tools?.length) {
    body.tools = options.tools.map((t) => ({
      type: "function",
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
  }
  const choice = options.toolChoice;
  if (choice !== undefined) {
    body.tool_choice =
      typeof choice === "object"
        ? { type: "function", name: choice.name }
        : choice;
  }
  if (options.promptCacheKey) body.prompt_cache_key = options.promptCacheKey;
  return { body, model, dropped: settings.dropped };
}

export function openaiTranslator(model: string, dropped: string[]): Translator {
  const usage = emptyUsage();
  const calls = new Map<string, { id: string; name: string }>();
  let id: string | undefined;
  let stop = "";
  let calledTools = false;
  return {
    feed(data) {
      if (data === "[DONE]") return [];
      if (data.type === "response.created") {
        id = data.response.id;
      } else if (data.type === "response.output_text.delta") {
        return [{ type: "text", text: data.delta }];
      } else if (
        data.type === "response.output_item.added" &&
        data.item.type === "function_call"
      ) {
        calls.set(data.item.id, {
          id: data.item.call_id,
          name: data.item.name,
        });
      } else if (data.type === "response.function_call_arguments.done") {
        const call = calls.get(data.item_id);
        if (call) {
          calledTools = true;
          return [
            {
              type: "tool_call",
              id: call.id,
              name: call.name,
              arguments: data.arguments,
            },
          ];
        }
      } else if (
        data.type === "response.completed" ||
        data.type === "response.incomplete" ||
        data.type === "response.failed"
      ) {
        const r = data.response;
        stop =
          r.status === "incomplete"
            ? (r.incomplete_details?.reason ?? "incomplete")
            : r.status;
        if (r.usage) {
          usage.inputTokens = r.usage.input_tokens; // already includes cached tokens
          usage.outputTokens = r.usage.output_tokens;
          usage.cacheReadTokens =
            r.usage.input_tokens_details?.cached_tokens ?? 0;
          usage.cacheWriteTokens =
            r.usage.input_tokens_details?.cache_write_tokens ?? 0;
        }
      } else if (data.type === "error") {
        // Responses stream errors carry code and message at the top level.
        throw new ProviderError(
          data.message ?? "stream error",
          200,
          data.code ?? "error",
        );
      }
      return [];
    },
    // A completed response that called functions ends in tool_calls, not stop.
    finish: () =>
      result(
        "openai",
        stop,
        usage,
        model,
        dropped,
        id,
        calledTools && stop === "completed" ? "tool_calls" : undefined,
      ),
  };
}

// ---------------------------------------------------------------- Gemini Interactions

export function geminiRequest(
  messages: Message[],
  options: ChatOptions,
  store = false,
): Built {
  // The Interactions reference names response_format, but its sub-fields could not be
  // confirmed (19 Nov 2026), and its function-tool shape was not checked: refuse both.
  refuse("gemini", options, { schema: false, tools: false });
  const model = resolveModel("gemini", options.model ?? "default");
  const settings = acceptedSettings(model, options);
  const { system, turns } = split(messages);
  const body: Json = { model, stream: true, store };
  if (options.previousResponseId) {
    // Server-side state: send only the new message.
    body.previous_interaction_id = options.previousResponseId;
    body.input = turns.at(-1)?.content ?? "";
  } else if (turns.length === 1) {
    body.input = turns[0]?.content;
  } else {
    // The step format for a client-held history could not be confirmed, so earlier
    // turns are written out as a labelled transcript in one text input.
    body.input = turns
      .map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.content}`)
      .join("\n\n");
  }
  if (system) body.system_instruction = system;
  const config: Json = {};
  if (options.maxTokens) config.max_output_tokens = options.maxTokens;
  if (settings.reasoningEffort)
    config.thinking_level = settings.reasoningEffort;
  if (Object.keys(config).length > 0) body.generation_config = config;
  return { body, model, dropped: settings.dropped };
}

export function geminiTranslator(model: string, dropped: string[]): Translator {
  const usage = emptyUsage();
  const outputSteps = new Set<number>();
  let id: string | undefined;
  let stop = "";
  return {
    feed(data) {
      if (data === "[DONE]") return [];
      const type = data.event_type;
      if (type === "interaction.created") {
        id = data.interaction.id;
      } else if (type === "step.start" && data.step.type === "model_output") {
        outputSteps.add(data.index);
      } else if (
        type === "step.delta" &&
        outputSteps.has(data.index) &&
        data.delta.type === "text"
      ) {
        return [{ type: "text", text: data.delta.text }];
      } else if (type === "interaction.completed") {
        stop = data.interaction.status;
        const u = data.interaction.usage ?? {};
        usage.inputTokens = u.total_input_tokens ?? 0;
        // Thinking tokens are counted apart and billed as output.
        usage.outputTokens =
          (u.total_output_tokens ?? 0) + (u.total_thought_tokens ?? 0);
        usage.cacheReadTokens = u.total_cached_tokens ?? 0;
      } else if (type === "error") {
        throw new ProviderError(
          data.error?.message ?? "stream error",
          200,
          data.error?.code ?? "error",
        );
      }
      return [];
    },
    finish: () => result("gemini", stop, usage, model, dropped, id),
  };
}

// ---------------------------------------------------------------- OpenAI-compatible

// #region compatible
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
// #endregion compatible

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

// #region anthropic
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
// #endregion anthropic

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

// #region langchain
/** finish_reason / stop_reason values from LangChain provider packages, lower-cased. */
const LANGCHAIN_STOPS: Record<string, StopReason> = {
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

  /** The built model has its own settings: only the signal is passed on to it. */
  private dropped(options: ChatOptions): string[] {
    const ours = options.model === "default" || options.model === this.modelId;
    return Object.entries(options)
      .filter(([key, value]) => value !== undefined && key !== "signal")
      .map(([key]) => key)
      .filter((key) => !(key === "model" && ours));
  }

  async *streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    refuse("langchain", options, { schema: false, tools: false });
    const usage = emptyUsage();
    let stop = "";
    const stream = await this.model.stream(
      messages.map((m) => ({ role: m.role, content: m.content })),
      options.signal ? { signal: options.signal } : {},
    );
    for await (const chunk of stream) {
      if (chunk.text) yield { type: "text", text: chunk.text };
      const meta = chunk.response_metadata ?? {};
      const reason = meta.stop_reason ?? meta.finish_reason;
      if (typeof reason === "string") stop = reason;
      // Chunks add up: input usually arrives on the first, output on the last.
      usage.inputTokens += chunk.usage_metadata?.input_tokens ?? 0;
      usage.outputTokens += chunk.usage_metadata?.output_tokens ?? 0;
    }
    // A model that reports no reason (LangChain's fake models, some packages) finished
    // its stream without an error: call it stop, but say the reason was unreported.
    const known = stop ? LANGCHAIN_STOPS[stop.toLowerCase()] : "stop";
    yield {
      type: "done",
      result: {
        text: "",
        toolCalls: [],
        stopReason: known ?? "error",
        providerStopReason: stop || "unreported",
        usage,
        model: this.modelId,
        droppedSettings: this.dropped(options),
      },
    };
  }

  chat(messages: Message[], options: ChatOptions = {}): Promise<ChatResult> {
    return collect(this.streamChat(messages, options));
  }
}
// #endregion langchain
