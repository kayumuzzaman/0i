/**
 * Lab 07 solution, step 5: the same Provider contract on top of each official SDK.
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
import {
  anthropicRequest,
  anthropicTranslator,
  type Built,
  geminiRequest,
  geminiTranslator,
  type Json,
  openaiRequest,
  openaiTranslator,
  type Translator,
} from "./providers.ts";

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

async function* translate(
  stream: AsyncIterable<unknown>,
  translator: Translator,
): AsyncIterable<ChatChunk> {
  for await (const event of stream) yield* translator.feed(event as Json);
  yield translator.finish();
}

// #region sdk-anthropic
export class AnthropicSdkProvider extends SdkBase {
  id = "anthropic";
  supportsStructuredOutput = true;
  supportsTools = true;
  constructor(private readonly client: Anthropic) {
    super();
  }

  async *streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const { body, model, dropped }: Built = anthropicRequest(messages, options);
    const stream = await this.client.messages.create(
      { ...body, stream: true } as Anthropic.MessageCreateParamsStreaming,
      { signal: options.signal },
    );
    yield* translate(stream, anthropicTranslator(model, dropped));
  }
}
// #endregion sdk-anthropic

// #region sdk-openai
export class OpenAISdkProvider extends SdkBase {
  id = "openai";
  supportsStructuredOutput = true;
  supportsTools = true;
  constructor(
    private readonly client: OpenAI,
    private readonly store = false,
  ) {
    super();
  }

  async *streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const { body, model, dropped } = openaiRequest(
      messages,
      options,
      this.store,
    );
    const stream = await this.client.responses.create(
      {
        ...body,
        stream: true,
      } as OpenAI.Responses.ResponseCreateParamsStreaming,
      { signal: options.signal },
    );
    yield* translate(stream, openaiTranslator(model, dropped));
  }
}
// #endregion sdk-openai

// #region sdk-gemini
export class GeminiSdkProvider extends SdkBase {
  id = "gemini";
  supportsStructuredOutput = false;
  supportsTools = false;
  supportsPromptCaching = true;
  constructor(
    private readonly client: GoogleGenAI,
    private readonly store = false,
  ) {
    super();
  }

  async *streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    const { body, model, dropped } = geminiRequest(
      messages,
      options,
      this.store,
    );
    // The SDK's overloads are keyed on literal types; the built body is plain JSON.
    const create = this.client.interactions.create as unknown as (
      params: Json,
      requestOptions?: { signal?: AbortSignal },
    ) => Promise<AsyncIterable<unknown>>;
    const stream = await create.call(
      this.client.interactions,
      { ...body, stream: true },
      options.signal ? { signal: options.signal } : undefined,
    );
    yield* translate(stream, geminiTranslator(model, dropped));
  }
}
// #endregion sdk-gemini
