import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Kit from "../solution/chatkit.ts";
import type * as Solution from "../solution/providers.ts";
import type * as Sdk from "../solution/sdk.ts";

const kit = await load<typeof Kit>("chatkit");
const {
  AnthropicProvider,
  OpenAIProvider,
  GeminiProvider,
  CompatibleProvider,
  LangChainProvider,
} = await load<typeof Solution>("providers");
const { AnthropicSdkProvider, OpenAISdkProvider, GeminiSdkProvider } =
  await load<typeof Sdk>("sdk");
const { recordedTransport, recordedFetch } = kit;

const REPLY =
  "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model.";
const ASK = [{ role: "user" as const, content: kit.STREAMS.prompt }];
const KEY = "test-only";

const build = {
  anthropic: (t: Kit.Transport) =>
    new AnthropicProvider({ transport: t, apiKey: KEY }),
  openai: (t: Kit.Transport) =>
    new OpenAIProvider({ transport: t, apiKey: KEY }),
  gemini: (t: Kit.Transport) =>
    new GeminiProvider({ transport: t, apiKey: KEY }),
  compatible: (t: Kit.Transport) => new CompatibleProvider({ transport: t }),
};

async function drain(stream: AsyncIterable<Kit.ChatChunk>) {
  const chunks: Kit.ChatChunk[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

describe("checkpoint 1: streaming chat with all providers, by hand", () => {
  for (const [name, make] of Object.entries(build)) {
    it(`${name} streams text pieces, then one done chunk`, async () => {
      const transport = recordedTransport(name);
      const chunks = await drain(make(transport).streamChat(ASK));
      const texts = chunks.filter((c) => c.type === "text");
      expect(texts.length).toBeGreaterThan(1);
      expect(texts.map((c) => (c.type === "text" ? c.text : "")).join("")).toBe(
        REPLY,
      );
      const last = chunks.at(-1);
      expect(last?.type).toBe("done");
      expect(chunks.filter((c) => c.type === "done")).toHaveLength(1);
      if (last?.type === "done") expect(last.result.stopReason).toBe("stop");
      expect(transport.requests).toHaveLength(1);
      expect(transport.requests[0]?.body.stream).toBe(true);
    });
  }

  it("chat() returns the joined text, no tool calls and the pinned model", async () => {
    const result = await build
      .anthropic(recordedTransport("anthropic"))
      .chat(ASK);
    expect(result.text).toBe(REPLY);
    expect(result.toolCalls).toEqual([]);
    expect(result.model).toBe("claude-opus-5-5");
    expect(result.responseId).toBe("msg_EXAMPLE01");
    expect(
      (await build.openai(recordedTransport("openai")).chat(ASK)).model,
    ).toBe("gpt-6.2-astra");
    const gemini = await build.gemini(recordedTransport("gemini")).chat(ASK);
    expect(gemini.model).toBe("gemini-4-hydrogen");
    // Gemini reports 18 answer tokens and 31 thinking tokens apart, and bills both as output.
    expect(gemini.usage.outputTokens).toBe(49);
  });

  it("each request uses its API's URL, auth header and system field", async () => {
    const messages = [
      { role: "system" as const, content: "Be brief." },
      ...ASK,
    ];
    const a = recordedTransport("anthropic");
    await build.anthropic(a).chat(messages);
    expect(a.requests[0]?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(a.requests[0]?.headers).toMatchObject({
      "x-api-key": KEY,
      "anthropic-version": "2026-10-21",
    });
    expect(a.requests[0]?.body).toMatchObject({
      system: "Be brief.",
      messages: ASK,
    });
    const o = recordedTransport("openai");
    await build.openai(o).chat(messages);
    expect(o.requests[0]?.url).toBe("https://api.openai.com/v1/responses");
    expect(o.requests[0]?.headers).toMatchObject({
      authorization: `Bearer ${KEY}`,
    });
    expect(o.requests[0]?.body).toMatchObject({
      instructions: "Be brief.",
      input: ASK,
      store: false,
    });
    const g = recordedTransport("gemini");
    await build.gemini(g).chat(messages);
    expect(g.requests[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    );
    expect(g.requests[0]?.headers).toMatchObject({ "x-goog-api-key": KEY });
    expect(g.requests[0]?.body).toMatchObject({
      system_instruction: "Be brief.",
      input: ASK[0]?.content,
    });
  });

  it("a recorded run never reads a key from the environment", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "must-not-leak");
    try {
      const t = recordedTransport("anthropic");
      await new AnthropicProvider({ transport: t }).chat(ASK);
      expect(t.requests[0]?.headers["x-api-key"]).not.toBe("must-not-leak");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("the compatible provider asks for usage and reads it from the last chunk", async () => {
    const t = recordedTransport("compatible");
    const result = await build.compatible(t).chat(ASK);
    expect(t.requests[0]?.body.stream_options).toEqual({ include_usage: true });
    expect(result.usage).toMatchObject({ inputTokens: 21, outputTokens: 19 });
  });

  it("translates cut-off replies to length and keeps the provider's value", async () => {
    const a = await build
      .anthropic(recordedTransport("anthropic-length"))
      .chat(ASK);
    expect([a.stopReason, a.providerStopReason]).toEqual([
      "length",
      "max_tokens",
    ]);
    const o = await build
      .openai(recordedTransport("openai-incomplete"))
      .chat(ASK);
    expect([o.stopReason, o.providerStopReason]).toEqual([
      "length",
      "max_output_tokens",
    ]);
  });

  it("an error event after HTTP 200 is raised, not returned as text", async () => {
    const provider = build.anthropic(recordedTransport("anthropic-overloaded"));
    await expect(provider.chat(ASK)).rejects.toMatchObject({
      name: "ProviderError",
      status: 200,
      type: "overloaded_error",
    });
  });

  it("a non-2xx status is raised with its status code", async () => {
    const failing: Kit.Transport = async () => ({
      status: 429,
      headers: { "retry-after": "3" },
      body: (async function* () {
        yield '{"type":"error","error":{"type":"rate_limit_error"}}';
      })(),
    });
    await expect(build.openai(failing).chat(ASK)).rejects.toMatchObject({
      name: "ProviderError",
      status: 429,
    });
  });

  it("an abort signal reaches the transport and stops the stream", async () => {
    const controller = new AbortController();
    const t = recordedTransport("anthropic");
    const chunks: Kit.ChatChunk[] = [];
    await expect(
      (async () => {
        for await (const chunk of build
          .anthropic(t)
          .streamChat(ASK, { signal: controller.signal })) {
          chunks.push(chunk);
          controller.abort();
        }
      })(),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(t.requests[0]?.signal).toBe(controller.signal);
    expect(chunks.filter((c) => c.type === "done")).toHaveLength(0);
  });

  it("sends only the settings a model accepts and reports the rest", async () => {
    const options = { temperature: 0.2, reasoningEffort: "low" as const };
    const a = recordedTransport("anthropic");
    const result = await build.anthropic(a).chat(ASK, options);
    expect(result.droppedSettings).toEqual(["temperature"]);
    expect(a.requests[0]?.body).not.toHaveProperty("temperature");
    expect(a.requests[0]?.body.output_config).toEqual({ effort: "low" });
    const c = recordedTransport("compatible");
    const local = await build.compatible(c).chat(ASK, options);
    expect(local.droppedSettings).toEqual(["reasoningEffort"]);
    expect(c.requests[0]?.body.temperature).toBe(0.2);
  });

  it("reports server-side state and a cache key that the API has no field for", async () => {
    const options = { promptCacheKey: "handbook", previousResponseId: "r_1" };
    const a = await build
      .anthropic(recordedTransport("anthropic"))
      .chat(ASK, options);
    // The key turned caching on (see checkpoint 3), so only the earlier response is lost.
    expect(a.droppedSettings).toEqual(["previousResponseId"]);
    const c = await build
      .compatible(recordedTransport("compatible"))
      .chat(ASK, options);
    expect(c.droppedSettings).toEqual(["promptCacheKey", "previousResponseId"]);
    const o = await build
      .openai(recordedTransport("openai"))
      .chat(ASK, options);
    expect(o.droppedSettings).toEqual([]);
  });

  it("app aliases resolve to pinned IDs and unknown names fail", () => {
    const provider = build.anthropic(recordedTransport("anthropic"));
    expect(provider.getModelId("small")).toBe("claude-haiku-5-5");
    expect(provider.getModelId("claude-opus-5-5")).toBe("claude-opus-5-5");
    expect(() => provider.getModelId("claude-latest")).toThrow(Error);
  });

  it("server-side state sends only the new turn with the previous ID", async () => {
    const history = [
      ...ASK,
      { role: "assistant" as const, content: REPLY },
      { role: "user" as const, content: "And when should I upgrade?" },
    ];
    const o = recordedTransport("openai");
    await new OpenAIProvider({ transport: o, apiKey: KEY, store: true }).chat(
      history,
      {
        previousResponseId: "resp_EARLIER",
      },
    );
    expect(o.requests[0]?.body).toMatchObject({
      previous_response_id: "resp_EARLIER",
      store: true,
      input: [history[2]],
    });
    const g = recordedTransport("gemini");
    await build.gemini(g).chat(history, { previousResponseId: "v1_EARLIER" });
    expect(g.requests[0]?.body).toMatchObject({
      previous_interaction_id: "v1_EARLIER",
      input: "And when should I upgrade?",
    });
  });
});

describe("checkpoint 2: structured output and tools", () => {
  const structuredOutput = {
    name: "tip",
    schema: {
      type: "object",
      properties: { tip: { type: "string" }, risk: { type: "string" } },
      required: ["tip", "risk"],
      additionalProperties: false,
    },
  };
  const tools = [
    {
      name: "lookup_model",
      description: "Look up the pinned model ID behind an app alias.",
      parameters: {
        type: "object",
        properties: { alias: { type: "string" } },
        required: ["alias"],
      },
    },
  ];

  it("Claude sends output_config.format and the text parses", async () => {
    const t = recordedTransport("anthropic-json");
    const result = await build.anthropic(t).chat(ASK, { structuredOutput });
    expect(t.requests[0]?.body.output_config).toEqual({
      format: { type: "json_schema", schema: structuredOutput.schema },
    });
    expect(JSON.parse(result.text)).toEqual({
      tip: "Pin the model ID and test upgrades",
      risk: "low",
    });
  });

  it("OpenAI sends text.format with a name and strict: true", async () => {
    const t = recordedTransport("openai-json");
    const result = await build.openai(t).chat(ASK, { structuredOutput });
    expect(t.requests[0]?.body.text).toEqual({
      format: {
        type: "json_schema",
        name: "tip",
        schema: structuredOutput.schema,
        strict: true,
      },
    });
    expect(JSON.parse(result.text).risk).toBe("low");
  });

  it("Claude sends tools as input_schema and yields one complete tool call", async () => {
    const t = recordedTransport("anthropic-tool");
    const chunks = await drain(
      build.anthropic(t).streamChat(ASK, { tools, toolChoice: "auto" }),
    );
    expect(t.requests[0]?.body.tools).toEqual([
      {
        name: "lookup_model",
        description: tools[0]?.description,
        input_schema: tools[0]?.parameters,
      },
    ]);
    expect(t.requests[0]?.body.tool_choice).toEqual({ type: "auto" });
    expect(chunks.filter((c) => c.type === "tool_call")).toEqual([
      {
        type: "tool_call",
        id: "toolu_EXAMPLE01",
        name: "lookup_model",
        arguments: '{"alias": "default"}',
      },
    ]);
    const done = chunks.at(-1);
    if (done?.type === "done")
      expect(done.result.stopReason).toBe("tool_calls");
    const result = await build
      .anthropic(recordedTransport("anthropic-tool"))
      .chat(ASK, { tools });
    expect(result.toolCalls).toHaveLength(1);
  });

  it("OpenAI sends function tools and yields the call with its call_id", async () => {
    const t = recordedTransport("openai-tool");
    const result = await build
      .openai(t)
      .chat(ASK, { tools, toolChoice: { name: "lookup_model" } });
    expect(t.requests[0]?.body.tools).toEqual([
      {
        type: "function",
        name: "lookup_model",
        description: tools[0]?.description,
        parameters: tools[0]?.parameters,
      },
    ]);
    expect(t.requests[0]?.body.tool_choice).toEqual({
      type: "function",
      name: "lookup_model",
    });
    expect(result.toolCalls).toEqual([
      {
        id: "call_EXAMPLE01",
        name: "lookup_model",
        arguments: '{"alias": "default"}',
      },
    ]);
    expect(result.stopReason).toBe("tool_calls");
  });

  it("a forced tool choice is refused for a model that forbids it", async () => {
    const t = recordedTransport("anthropic-tool");
    await expect(async () =>
      build.anthropic(t).chat(ASK, { tools, toolChoice: "required" }),
    ).rejects.toThrow("forced tool choice");
    expect(t.requests).toHaveLength(0);
    const small = recordedTransport("anthropic-tool");
    await build
      .anthropic(small)
      .chat(ASK, { model: "small", tools, toolChoice: "required" });
    expect(small.requests[0]?.body.tool_choice).toEqual({ type: "any" });
  });

  it("providers without the feature refuse before sending", async () => {
    for (const [name, make] of [
      ["gemini", build.gemini],
      ["compatible", build.compatible],
    ] as const) {
      const t = recordedTransport(name);
      const provider = make(t);
      expect(provider.supportsTools).toBe(false);
      await expect(async () => provider.chat(ASK, { tools })).rejects.toThrow(
        "tools",
      );
      expect(t.requests).toHaveLength(0);
    }
    const g = recordedTransport("gemini");
    const gemini = build.gemini(g);
    expect(gemini.supportsStructuredOutput).toBe(false);
    await expect(async () =>
      gemini.chat(ASK, { structuredOutput }),
    ).rejects.toThrow("structured output");
    expect(g.requests).toHaveLength(0);
  });
});

describe("checkpoint 3: prompt caching demo", () => {
  const conversation = [
    { role: "system" as const, content: "(a 6,000-token team handbook)" },
    ...ASK,
  ];

  it("Claude marks the request and reports a write, then a read", async () => {
    const t = recordedTransport("anthropic-cache-1", "anthropic-cache-2");
    const provider = build.anthropic(t);
    const first = await provider.chat(conversation, {
      promptCacheKey: "handbook",
    });
    const second = await provider.chat(conversation, {
      promptCacheKey: "handbook",
    });
    expect(t.requests[0]?.body.cache_control).toEqual({ type: "ephemeral" });
    expect(first.usage).toEqual({
      inputTokens: 6020,
      outputTokens: 41,
      cacheReadTokens: 0,
      cacheWriteTokens: 6020,
    });
    expect(second.usage).toEqual({
      inputTokens: 6085,
      outputTokens: 41,
      cacheReadTokens: 6020,
      cacheWriteTokens: 65,
    });
  });

  it("OpenAI sends prompt_cache_key and reports cached tokens inside input", async () => {
    const t = recordedTransport("openai-cache-1", "openai-cache-2");
    const provider = build.openai(t);
    const first = await provider.chat(conversation, {
      promptCacheKey: "handbook",
    });
    const second = await provider.chat(conversation, {
      promptCacheKey: "handbook",
    });
    expect(t.requests[1]?.body.prompt_cache_key).toBe("handbook");
    expect(first.usage.cacheReadTokens).toBe(0);
    expect(second.usage).toMatchObject({
      inputTokens: 6085,
      cacheReadTokens: 6020,
    });
  });

  it("without a key, Claude's request carries no cache marker", async () => {
    const t = recordedTransport("anthropic");
    await build.anthropic(t).chat(ASK);
    expect(t.requests[0]?.body).not.toHaveProperty("cache_control");
  });
});

describe("checkpoint 4: the SDK way gives the same chunks", () => {
  const sdks = {
    anthropic: (f: typeof fetch) =>
      new AnthropicSdkProvider(
        new Anthropic({ apiKey: KEY, fetch: f, maxRetries: 0 }),
      ),
    openai: (f: typeof fetch) =>
      new OpenAISdkProvider(
        new OpenAI({ apiKey: KEY, fetch: f, maxRetries: 0 }),
      ),
    gemini: (f: typeof fetch) =>
      new GeminiSdkProvider(
        new GoogleGenAI({ apiKey: KEY, httpOptions: { fetch: f } }),
      ),
  };
  const cases: [keyof typeof sdks, string, Kit.ChatOptions][] = [
    ["anthropic", "anthropic", {}],
    ["anthropic", "anthropic-cache-2", { promptCacheKey: "handbook" }],
    ["openai", "openai", {}],
    ["openai", "openai-tool", { toolChoice: "auto" }],
    ["gemini", "gemini", {}],
  ];
  const tools = [
    {
      name: "lookup_model",
      description: "Look up a model.",
      parameters: { type: "object" },
    },
  ];

  for (const [name, recording, extra] of cases) {
    it(`${name} SDK over ${recording} matches the by-hand provider`, async () => {
      const options = { ...extra, ...(extra.toolChoice ? { tools } : {}) };
      const fake = recordedFetch(recording);
      const viaSdk = await drain(sdks[name](fake).streamChat(ASK, options));
      const hand = recordedTransport(recording);
      const byHand = await drain(build[name](hand).streamChat(ASK, options));
      expect(viaSdk).toEqual(byHand);
      // The SDK sent the same JSON body to the same endpoint, with no network involved.
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0]?.body).toEqual(hand.requests[0]?.body);
    });
  }

  it("every SDK adapter hands the caller's abort signal to the SDK client", async () => {
    // TypeScript's cancellation equivalent of Python's per-request timeout: without it
    // a request can run for as long as the SDK's own default allows.
    const controller = new AbortController();
    type Create = (...args: unknown[]) => Promise<unknown>;
    for (const name of ["anthropic", "openai", "gemini"] as const) {
      const fake = recordedFetch(name);
      const provider = sdks[name](fake);
      const client = (
        provider as unknown as {
          client: Record<string, { create?: Create }>;
        }
      ).client;
      const resource =
        client.messages ?? client.responses ?? client.interactions;
      if (!resource?.create)
        throw new Error(`no create() on the ${name} client`);
      const seen: unknown[][] = [];
      const original = resource.create;
      resource.create = (async (...args: unknown[]) => {
        seen.push(args);
        return original.apply(resource, args);
      }) as Create;
      await drain(provider.streamChat(ASK, { signal: controller.signal }));
      const requestOptions = seen[0]?.[1] as
        | { signal?: AbortSignal }
        | undefined;
      expect(requestOptions?.signal).toBe(controller.signal);
    }
  });
});

describe("checkpoint 5: LangChain wrapper", () => {
  it("LangChain's fake chat model streams the same text through the wrapper", async () => {
    const model = new FakeListChatModel({ responses: [REPLY] });
    const stream = vi.spyOn(model, "stream");
    const viaLangChain = new LangChainProvider(model);
    const chunks = await drain(viaLangChain.streamChat(ASK));
    expect(chunks.filter((c) => c.type === "text").length).toBeGreaterThan(1);
    const direct = await build
      .anthropic(recordedTransport("anthropic"))
      .chat(ASK);
    const done = chunks.at(-1);
    expect(done?.type === "done" && done.result).toMatchObject({
      stopReason: "stop",
      providerStopReason: "unreported",
    });
    const text = chunks.map((c) => (c.type === "text" ? c.text : "")).join("");
    expect(text).toBe(direct.text);
    expect(stream.mock.calls[0]?.[0]).toEqual(ASK);
  });

  it("names every setting that it does not pass on to the model", async () => {
    const model = new FakeListChatModel({ responses: [REPLY] });
    const stream = vi.spyOn(model, "stream");
    const provider = new LangChainProvider(model, "langchain", "my-model");
    const { signal } = new AbortController();
    const settings = {
      temperature: 0.1,
      topP: 0.9,
      maxTokens: 5,
      reasoningEffort: "low",
      promptCacheKey: "k",
      previousResponseId: "r",
    } as const;
    const { droppedSettings } = await provider.chat(ASK, {
      ...settings,
      signal,
    });
    expect([...droppedSettings].sort()).toEqual(Object.keys(settings).sort());
    // The signal is the one setting that reaches the model.
    expect(stream.mock.calls[0]?.[1]).toEqual({ signal });

    const droppedFor = async (options: Kit.ChatOptions) =>
      (await provider.chat(ASK, options)).droppedSettings;
    expect(await droppedFor({})).toEqual([]);
    expect(await droppedFor({ temperature: undefined })).toEqual([]);
    expect(await droppedFor({ model: "default" })).toEqual([]);
    expect(await droppedFor({ model: "my-model" })).toEqual([]);
    expect(await droppedFor({ model: "small" })).toEqual(["model"]);
  });

  it("maps reported stop reasons case-insensitively, including Gemini's", async () => {
    const stub = (reason: string) => ({
      async stream() {
        return (async function* () {
          yield { text: "x", response_metadata: { finish_reason: reason } };
        })();
      },
    });
    const stopOf = async (reason: string) =>
      (await new LangChainProvider(stub(reason)).chat(ASK)).stopReason;
    expect(await stopOf("end_turn")).toBe("stop");
    expect(await stopOf("STOP")).toBe("stop");
    expect(await stopOf("MAX_TOKENS")).toBe("length");
    expect(await stopOf("SAFETY")).toBe("content_filter");
    expect(await stopOf("SOMETHING_NEW")).toBe("error");
  });
});

it("the starter and solution share identical chatkit copies", () => {
  const read = (part: string) =>
    readFileSync(new URL(`../${part}/chatkit.ts`, import.meta.url), "utf8");
  expect(read("starter")).toBe(read("solution"));
});
