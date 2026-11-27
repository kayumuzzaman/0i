/**
 * Lab 07 starter, step 5: the same Provider contract on top of each official SDK.
 *
 * The SDK takes over transport, authentication headers, retries and SSE parsing, and
 * hands back typed event objects with the same fields as the wire JSON. So each adapter
 * builds its body with the by-hand request builder and feeds the SDK's events to the
 * by-hand translator: only the middle changes.
 *
 * Offline, pass a client built with recordedFetch(...) as its fetch hook, maxRetries: 0.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { GoogleGenAI } from "@google/genai";
import type OpenAI from "openai";
import {
  type ChatChunk,
  type ChatOptions,
  type ChatResult,
  collect,
  type Message,
  type Provider,
  resolveModel,
} from "./chatkit.ts";
import type { Json, Translator } from "./providers.ts";

abstract class SdkBase implements Provider {
  abstract id: string;
  abstract supportsStructuredOutput: boolean;
  abstract supportsTools: boolean;
  supportsPromptCaching = true;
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
}

async function* _translate(
  stream: AsyncIterable<unknown>,
  translator: Translator,
): AsyncIterable<ChatChunk> {
  for await (const event of stream) yield* translator.feed(event as Json);
  yield translator.finish();
}

export class AnthropicSdkProvider extends SdkBase {
  id = "anthropic";
  supportsStructuredOutput = true;
  supportsTools = true;
  constructor(private readonly client: Anthropic) {
    super();
  }

  // Step 5: build the body with anthropicRequest, call the SDK with stream: true and
  // { signal }, and feed every SDK event to anthropicTranslator.
  streamChat(
    _messages: Message[],
    _options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    void this.client;
    throw new Error(
      "not implemented yet: Lab 07 step 5: AnthropicSdkProvider.streamChat",
    );
  }
}

export class OpenAISdkProvider extends SdkBase {
  id = "openai";
  supportsStructuredOutput = true;
  supportsTools = true;
  constructor(
    private readonly client: OpenAI,
    readonly _store = false,
  ) {
    super();
  }

  // Step 5: build the body with openaiRequest, call the SDK with stream: true and
  // { signal }, and feed every SDK event to openaiTranslator.
  streamChat(
    _messages: Message[],
    _options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    void this.client;
    throw new Error(
      "not implemented yet: Lab 07 step 5: OpenAISdkProvider.streamChat",
    );
  }
}

export class GeminiSdkProvider extends SdkBase {
  id = "gemini";
  supportsStructuredOutput = false;
  supportsTools = false;
  supportsPromptCaching = true;
  constructor(
    private readonly client: GoogleGenAI,
    readonly _store = false,
  ) {
    super();
  }

  // Step 5: build the body with geminiRequest, call the SDK with stream: true and
  // { signal }, and feed every SDK event to geminiTranslator.
  streamChat(
    _messages: Message[],
    _options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    void this.client;
    throw new Error(
      "not implemented yet: Lab 07 step 5: GeminiSdkProvider.streamChat",
    );
  }
}
