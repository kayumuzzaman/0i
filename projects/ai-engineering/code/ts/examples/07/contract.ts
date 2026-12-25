/**
 * The provider layer's contract (Chapter 7). Project A builds on exactly these types,
 * so change them only together with every provider that implements them.
 *
 * One interface, many wire formats: each provider class translates these shapes to and
 * from its own API (Claude Messages, OpenAI Responses, Gemini Interactions, an
 * OpenAI-compatible Chat Completions server, an official SDK, or a LangChain chat model).
 *
 * Rules every provider keeps:
 * - streamChat yields zero or more "text" and "tool_call" chunks, then exactly one "done".
 * - An option the provider cannot honour at all (structuredOutput, tools) throws before
 *   any request is sent. A setting the chosen model does not accept (temperature,
 *   reasoningEffort) is left out and named in droppedSettings.
 * - An error reported inside a stream after HTTP 200 is thrown, never returned as text.
 */

// #region contract
export type Role = "system" | "user" | "assistant";

export interface Message {
  role: Role;
  content: string;
}

/** The common stop reasons every provider translates its own values into. */
export type StopReason =
  | "stop" // finished normally (or hit one of your stop sequences)
  | "length" // cut off by an output cap or the context window: treat as incomplete
  | "tool_calls" // the model wants a tool run (Chapter 16)
  | "content_filter" // refused or filtered
  | "error"; // the provider reported a failure, or a state this layer does not handle

export type Effort = "low" | "medium" | "high";

/** A function the model may ask you to run; parameters is a JSON Schema object. */
export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** "required" forces some tool; { name } forces that tool. Not every model allows forcing. */
export type ToolChoice = "auto" | "none" | "required" | { name: string };

/** A complete tool call: arguments is the JSON text the model wrote, not yet parsed. */
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatOptions {
  /** An app alias ("default", "small") or a pinned model ID; see Provider.getModelId. */
  model?: string;
  /** Sampling settings are sent only to models that accept them; see droppedSettings. */
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  reasoningEffort?: Effort;
  /** Ask for JSON that matches this schema. Throws on providers that cannot. */
  structuredOutput?: { name: string; schema: Record<string, unknown> };
  /** Offer tools. Throws on providers that cannot, and for forced choices on models that forbid them. */
  tools?: Tool[];
  toolChoice?: ToolChoice;
  /** Turn prompt caching on. OpenAI uses the value as prompt_cache_key; Claude uses
   * automatic caching; Gemini caches implicitly, so it needs no setting. */
  promptCacheKey?: string;
  /** Continue server-side state: OpenAI previous_response_id, Gemini previous_interaction_id.
   * The other APIs have none, so their providers name it in droppedSettings. */
  previousResponseId?: string;
  /** Cancel the request: aborting stops the network read and rejects the stream. */
  signal?: AbortSignal;
}

export interface Usage {
  /** All input tokens, cached or not. */
  inputTokens: number;
  outputTokens: number;
  /** The part of inputTokens read from a prompt cache. */
  cacheReadTokens: number;
  /** The part of inputTokens written to a prompt cache (Claude and OpenAI report this). */
  cacheWriteTokens: number;
}

/** What streamChat yields: text and tool calls as they complete, then exactly one "done". */
export type ChatChunk =
  | { type: "text"; text: string }
  | ({ type: "tool_call" } & ToolCall)
  | { type: "done"; result: ChatResult };

export interface ChatResult {
  text: string;
  toolCalls: ToolCall[];
  stopReason: StopReason;
  /** The provider's own value, kept for logs: "end_turn", "max_output_tokens", ... */
  providerStopReason: string;
  usage: Usage;
  /** The pinned model ID that was sent. */
  model: string;
  /** Server-side state handle: a response or interaction ID, when the API returns one. */
  responseId?: string;
  /** Settings this model or API does not accept, left out instead of causing a 400. */
  droppedSettings: string[];
}

export interface Provider {
  id: string;
  supportsStructuredOutput: boolean;
  supportsPromptCaching: boolean;
  supportsTools: boolean;
  /** Resolve an app alias to a pinned model ID; a known pinned ID passes through. */
  getModelId(alias: string): string;
  streamChat(
    messages: Message[],
    options?: ChatOptions,
  ): AsyncIterable<ChatChunk>;
  chat(messages: Message[], options?: ChatOptions): Promise<ChatResult>;
}
// #endregion contract
