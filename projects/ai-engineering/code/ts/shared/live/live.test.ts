/**
 * The live-mode switch, tested against a tiny HTTP stub on 127.0.0.1.
 *
 * No model and no network. The stub runs in a worker thread, so it keeps answering
 * while `chatSync` blocks the main thread. It answers from the request alone:
 * - a last message "SHOW" gets back, as the reply text, the path, the auth header and
 *   the body it received;
 * - a last message starting "TOOL " gets a tool call named after the rest;
 * - the model "missing" gets a 404, like Ollama for a model that is not pulled;
 * - anything else gets "echo: <last message>".
 */
import { Worker } from "node:worker_threads";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  agentProviderFromEnv,
  chatText,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  isLive,
  LiveAgentProvider,
  LiveError,
  LiveProvider,
  LiveResponsesSeam,
  liveConfig,
  liveMaxTokens,
  liveTimeoutMs,
  parseJsonReply,
  providerFromEnv,
  responsesSeamFromEnv,
} from "./index.ts";

const STUB = `
const http = require("node:http");
const { parentPort } = require("node:worker_threads");
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw);
    const last = body.messages[body.messages.length - 1].content;
    const send = (status, value) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (body.model === "missing") return send(404, { error: { message: 'model "missing" not found' } });
    let message = { role: "assistant", content: "echo: " + last };
    let finish = "stop";
    if (last === "SHOW") message.content = JSON.stringify({ path: req.url, auth: req.headers.authorization, body });
    if (typeof last === "string" && last.startsWith("TOOL ")) {
      message = { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function",
        function: { name: last.slice(5), arguments: JSON.stringify({ query: "login" }) } }] };
      finish = "tool_calls";
    }
    send(200, { model: body.model, choices: [{ index: 0, message, finish_reason: finish }],
      usage: { prompt_tokens: 12, completion_tokens: 3 } });
  });
});
server.listen(0, "127.0.0.1", () => parentPort.postMessage(server.address().port));
`;

let worker: Worker;
let url = "";

beforeAll(async () => {
  worker = new Worker(STUB, { eval: true });
  const port = await new Promise<number>((resolve) =>
    worker.once("message", resolve),
  );
  url = `http://127.0.0.1:${port}/v1`;
});

afterAll(async () => {
  await worker.terminate();
});

const recorded = new LiveProvider("http://recorded.invalid/v1", "recorded");

describe("the switch", () => {
  it("is offline by default and returns the recorded provider unchanged", () => {
    expect(providerFromEnv(recorded, {})).toBe(recorded);
    expect(providerFromEnv(recorded, { LIVE: "0" })).toBe(recorded);
    expect(isLive({})).toBe(false);
    expect(() => providerFromEnv(undefined, {})).toThrow(/LIVE=1/);
  });

  it("LIVE=1 points at Ollama's compatible endpoint by default", () => {
    const provider = providerFromEnv(recorded, { LIVE: "1" });
    expect(provider).toBeInstanceOf(LiveProvider);
    expect((provider as LiveProvider).baseUrl).toBe(DEFAULT_BASE_URL);
    expect(DEFAULT_BASE_URL).toBe("http://localhost:11434/v1");
    expect(provider.getModelId("default")).toBe(DEFAULT_MODEL);
    expect(DEFAULT_MODEL).toBe("llama3.2");
    expect(
      liveConfig({
        LIVE: "1",
        LIVE_BASE_URL: "http://h:1/v1/",
        LIVE_MODEL: "qwen3",
      }),
    ).toEqual({ baseUrl: "http://h:1/v1", model: "qwen3", apiKey: "ollama" });
  });

  it("reads LIVE_TIMEOUT and LIVE_MAX_TOKENS from the environment", () => {
    expect(liveTimeoutMs({})).toBe(120_000);
    expect(liveTimeoutMs({ LIVE_TIMEOUT: "600" })).toBe(600_000);
    expect(liveMaxTokens({})).toBeUndefined();
    expect(liveMaxTokens({ LIVE_MAX_TOKENS: "256" })).toBe(256);
    expect(() => liveTimeoutMs({ LIVE_TIMEOUT: "soon" })).toThrow(
      /LIVE_TIMEOUT/,
    );
    expect(() => liveMaxTokens({ LIVE_MAX_TOKENS: "0" })).toThrow(
      /LIVE_MAX_TOKENS/,
    );
    const provider = providerFromEnv(recorded, {
      LIVE: "1",
      LIVE_TIMEOUT: "600",
      LIVE_MAX_TOKENS: "256",
    }) as LiveProvider;
    expect(provider.timeoutMs).toBe(600_000);
    const messages = [{ role: "user", content: "x" }];
    expect(provider.requestBody(messages).body.max_tokens).toBe(256);
    expect(
      provider.requestBody(messages, { maxTokens: 64 }).body.max_tokens,
    ).toBe(64);
    expect(
      provider.requestBody(messages, { maxTokens: 4000 }).body.max_tokens,
    ).toBe(256);
    expect(new LiveProvider().requestBody(messages).body).not.toHaveProperty(
      "max_tokens",
    );
  });

  it("ignores LIVE=1 inside a test run unless LIVE_IN_TESTS=1", () => {
    const saved = { ...process.env };
    process.env.VITEST = "true";
    process.env.LIVE = "1";
    try {
      expect(providerFromEnv(recorded)).toBe(recorded);
      process.env.LIVE_IN_TESTS = "1";
      expect(providerFromEnv(recorded)).toBeInstanceOf(LiveProvider);
    } finally {
      for (const key of ["LIVE", "LIVE_IN_TESTS", "VITEST"]) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });
});

describe("LiveProvider", () => {
  it("sends a Chat Completions body and reads the answer", async () => {
    const provider = providerFromEnv(recorded, {
      LIVE: "1",
      LIVE_BASE_URL: url,
      LIVE_MODEL: "m1",
    });
    const shown = JSON.parse(
      (
        await provider.chat(
          [
            { role: "system", content: "Be brief." },
            { role: "user", content: "SHOW" },
          ],
          {
            model: "default",
            maxTokens: 50,
            temperature: 0,
            toolChoice: "auto",
          },
        )
      ).text,
    );
    expect(shown.path).toBe("/v1/chat/completions");
    expect(shown.auth).toBe("Bearer ollama");
    expect(shown.body).toEqual({
      model: "m1",
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "SHOW" },
      ],
      stream: false,
      max_tokens: 50,
      temperature: 0,
    });
    const result = await provider.chat([{ role: "user", content: "Hi" }], {
      toolChoice: "auto",
      model: "default",
    });
    expect(result.text).toBe("echo: Hi");
    expect(result.stopReason).toBe("stop");
    expect(result.usage.inputTokens).toBe(12);
    expect(result.usage.outputTokens).toBe(3);
    expect(result.droppedSettings).toEqual(["toolChoice", "model"]);
    const kinds: string[] = [];
    for await (const chunk of provider.streamChat([
      { role: "user", content: "again" },
    ]))
      kinds.push(chunk.type);
    expect(kinds).toEqual(["text", "done"]);
    expect(await chatText(provider, "third")).toBe("echo: third");
  });

  it("sends structured output and tools", async () => {
    const provider = new LiveProvider(url, "m1");
    const schema = {
      type: "object",
      properties: { label: { type: "string" } },
    };
    const tool = {
      name: "search",
      description: "Search",
      parameters: { type: "object", properties: {} },
    };
    const shown = JSON.parse(
      (
        await provider.chat([{ role: "user", content: "SHOW" }], {
          structuredOutput: { name: "triage", schema },
          tools: [tool],
        })
      ).text,
    );
    expect(shown.body.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: "triage", schema, strict: true },
    });
    expect(shown.body.tools).toEqual([{ type: "function", function: tool }]);
    expect(parseJsonReply('```json\n{"label": "bug"}\n```')).toEqual({
      label: "bug",
    });
  });

  it("chatSync blocks and gives the same answer", () => {
    const provider = new LiveProvider(url, "m1");
    const result = provider.chatSync([{ role: "user", content: "sync" }]);
    expect(result.text).toBe("echo: sync");
    expect(provider.requests).toHaveLength(1);
    expect(() =>
      new LiveProvider(url, "missing").chatSync([
        { role: "user", content: "x" },
      ]),
    ).toThrow(/HTTP 404/);
    expect(() =>
      new LiveProvider("http://127.0.0.1:9/v1", "m1", "ollama", 3_000).chatSync(
        [{ role: "user", content: "x" }],
      ),
    ).toThrow(/ollama pull m1/);
  });

  it("says what went wrong", async () => {
    await expect(
      new LiveProvider(url, "missing").chat([{ role: "user", content: "x" }]),
    ).rejects.toThrow(/HTTP 404/);
    await expect(
      new LiveProvider("http://127.0.0.1:9/v1", "m1", "ollama", 3_000).chat([
        { role: "user", content: "x" },
      ]),
    ).rejects.toThrow(/ollama pull m1/);
    expect(() => parseJsonReply("not json")).toThrow(LiveError);
  });
});

describe("agent adapters", () => {
  it("turns tool calls into agent messages and tool results into tool messages", async () => {
    const env = { LIVE: "1", LIVE_BASE_URL: url };
    const tools = [
      {
        name: "search_issues",
        description: "Search",
        parameters: { type: "object" },
      },
    ];
    const agent = agentProviderFromEnv("recorded", tools, "You triage.", env);
    expect(agent).toBeInstanceOf(LiveAgentProvider);
    const live = agent as LiveAgentProvider;
    const first = await live.generateNext([
      { role: "user", content: "TOOL search_issues" },
    ]);
    expect(first.toolCalls).toEqual([
      { id: "call_1", name: "search_issues", arguments: '{"query":"login"}' },
    ]);
    const second = await live.generateNext([
      { role: "user", content: "TOOL search_issues" },
      first,
      {
        role: "tool",
        content: "",
        toolResult: { callId: "call_1", result: [1], isError: false },
      },
      { role: "user", content: "SHOW" },
    ]);
    const shown = JSON.parse(second.content);
    expect(shown.body.messages[0]).toEqual({
      role: "system",
      content: "You triage.",
    });
    expect(shown.body.messages[2].tool_calls[0].function.name).toBe(
      "search_issues",
    );
    expect(shown.body.messages[3]).toEqual({
      role: "tool",
      tool_call_id: "call_1",
      content: "[1]",
    });
    expect(shown.body.tools[0].function.name).toBe("search_issues");
    expect(agentProviderFromEnv("recorded", tools, undefined, {})).toBe(
      "recorded",
    );
  });

  it("round-trips Responses items", async () => {
    const seam = responsesSeamFromEnv("recorded", undefined, {
      LIVE: "1",
      LIVE_BASE_URL: url,
    });
    expect(seam).toBeInstanceOf(LiveResponsesSeam);
    const response = await (seam as LiveResponsesSeam).responses.create({
      model: "recorded-fixture",
      input: [{ type: "message", role: "user", content: "TOOL route" }],
      tools: [
        {
          type: "function",
          name: "route",
          description: "Route",
          parameters: { type: "object" },
          strict: false,
        },
      ],
    });
    expect(response.output).toEqual([
      {
        type: "function_call",
        call_id: "call_1",
        name: "route",
        arguments: '{"query":"login"}',
      },
    ]);
    expect(responsesSeamFromEnv("recorded", undefined, {})).toBe("recorded");
  });
});
