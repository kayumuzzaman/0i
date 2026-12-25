/**
 * Project A acceptance tests. `pnpm project A` runs them against your starter;
 * `pnpm project A --solution` against the reference. Offline: every provider replays its
 * Chapter 7 EXAMPLE recording, and the global fetch is replaced so that any real
 * network call fails the test.
 */
import { readFileSync } from "node:fs";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSse, STREAMS, toSse } from "../../../labs/07/solution/chatkit.ts";
import { load } from "../../../scripts/target.ts";
import type * as AppModule from "../solution/app.ts";
import type * as ChatbotModule from "../solution/chatbot.ts";
import type * as RegistryModule from "../solution/registry.ts";
import type * as ServerModule from "../solution/server.ts";

const { createApp, WEB_ROOT, MAX_BODY_BYTES } =
  await load<typeof AppModule>("app");
const { ChatService, MAX_MESSAGE, MAX_TURNS } =
  await load<typeof ChatbotModule>("chatbot");
const registry = await load<typeof RegistryModule>("registry");
const { createService } = await load<typeof ServerModule>("server");
const { PROVIDERS, recordedConnections, isLocal, localOnly } = registry;

const REPLY =
  "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model.";
const PROMPT = STREAMS.prompt;
const JSON_HEADERS = { "content-type": "application/json" };

type Event = { event: string; data: Record<string, unknown> };
type Logged = { provider: string; url: string; body: Record<string, unknown> };

function setup(
  options: {
    entries?: RegistryModule.ProviderEntry[];
    connections?: RegistryModule.Connections;
    lockLocalOnly?: boolean;
  } = {},
) {
  const recorded = recordedConnections();
  const service = new ChatService({
    connections: options.connections ?? recorded,
    ...(options.entries ? { entries: options.entries } : {}),
    ...(options.lockLocalOnly ? { lockLocalOnly: true } : {}),
  });
  return { app: createApp(service), log: recorded.log as Logged[] };
}

function post(app: Hono, path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
}

async function json(response: Response | Promise<Response>) {
  return (await (await response).json()) as Record<string, unknown>;
}

async function* once(text: string): AsyncIterable<string> {
  yield text;
}

async function parse(text: string): Promise<Event[]> {
  const out: Event[] = [];
  for await (const e of parseSse(once(text))) {
    out.push({ event: e.event ?? "message", data: JSON.parse(e.data) });
  }
  return out;
}

/** Expect a status; on failure the message shows the server's answer (a TODO, say). */
async function expectStatus(response: Response, status: number) {
  if (response.status !== status) {
    expect(response.status, await response.clone().text()).toBe(status);
  }
}

/** POST /api/chat and parse the server-sent events. */
async function chat(app: Hono, message: string, thinkHarder?: boolean) {
  const response = await post(app, "/api/chat", {
    message,
    ...(thinkHarder === undefined ? {} : { thinkHarder }),
  });
  await expectStatus(response, 200);
  return parse(await response.text());
}

/**
 * Recorded connections whose replies pause after the first text piece until the test
 * calls release(), so a test can see what reached the client while the provider is
 * still streaming. Every request's abort signal is kept.
 */
function gatedConnections() {
  const recorded = recordedConnections();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const signals: AbortSignal[] = [];
  const connections: RegistryModule.Connections = {
    ...recorded,
    transport(entry) {
      return async (request) => {
        if (request.signal) signals.push(request.signal);
        const text = toSse(STREAMS.streams[entry.recording]?.events ?? []);
        const cut = text.indexOf("\n\n", text.indexOf("text_delta")) + 2;
        async function* body() {
          yield text.slice(0, cut);
          await gate;
          request.signal?.throwIfAborted();
          yield text.slice(cut);
        }
        return {
          status: 200,
          headers: { "content-type": "text/event-stream" },
          body: body(),
        };
      };
    },
  };
  return { connections, release, signals };
}

type Reader = ReadableStreamDefaultReader<Uint8Array>;

/** Read until seen.text satisfies want, failing with why after ms milliseconds. */
async function readUntil(
  reader: Reader,
  seen: { text: string },
  want: (text: string) => boolean,
  why: string,
  ms = 2000,
) {
  const decoder = new TextDecoder();
  const deadline = Date.now() + ms;
  while (!want(seen.text)) {
    const left = deadline - Date.now();
    const step = await Promise.race([
      reader.read(),
      new Promise<"timeout">((r) => setTimeout(() => r("timeout"), left)),
    ]);
    if (step === "timeout") throw new Error(why);
    if (step.done) break;
    seen.text += decoder.decode(step.value, { stream: true });
  }
}

const done = (list: Event[]) => list.find((e) => e.event === "done")?.data;
const text = (list: Event[]) =>
  list
    .filter((e) => e.event === "delta")
    .map((e) => e.data.text)
    .join("");

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchSpy = vi.fn(() => {
    throw new Error("the network was called during an offline test");
  });
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(fetchSpy).not.toHaveBeenCalled();
});

describe("Project A acceptance", () => {
  it("test_streaming_works: each piece reaches the client while the provider is still streaming", async () => {
    const { connections, release } = gatedConnections();
    const { app } = setup({ connections });
    const response = await post(app, "/api/chat", { message: PROMPT });
    await expectStatus(response, 200);
    expect(response.headers.get("content-type")).toMatch(/^text\/event-stream/);
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const seen = { text: "" };
    try {
      await readUntil(
        reader,
        seen,
        (t) => t.includes("event: delta"),
        "no delta reached the client while the provider was still streaming: is the reply buffered?",
      );
      expect(seen.text).toContain("event: start");
      expect(seen.text).not.toContain("event: done");
    } finally {
      release();
    }
    await readUntil(reader, seen, () => false, "the stream never ended");
    const list = await parse(seen.text);
    expect(list[0]?.event).toBe("start");
    expect(list.filter((e) => e.event === "delta").length).toBeGreaterThan(1);
    expect(text(list)).toBe(REPLY);
    expect(list.at(-1)?.event).toBe("done");
    expect(list.filter((e) => e.event === "done")).toHaveLength(1);
    const result = done(list) as Record<string, unknown>;
    expect(result.stopReason).toBe("stop");
    expect(result.provider).toBe("anthropic");
    expect(
      (result.usage as { outputTokens: number }).outputTokens,
    ).toBeGreaterThan(0);
  });

  it("test_streaming_works: cancelling a reply stops the provider, sends no error and keeps nothing", async () => {
    const { connections, release, signals } = gatedConnections();
    const { app } = setup({ connections });
    const cancel = new AbortController();
    const response = await app.request("/api/chat", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ message: PROMPT }),
      signal: cancel.signal,
    });
    await expectStatus(response, 200);
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const seen = { text: "" };
    await readUntil(
      reader,
      seen,
      (t) => t.includes("event: delta"),
      "no delta arrived",
    );
    cancel.abort();
    release();
    await readUntil(reader, seen, () => false, "the stream never ended").catch(
      () => {},
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(signals[0]?.aborted).toBe(true);
    expect(seen.text).not.toContain("event: error");
    expect(seen.text).not.toContain("event: done");
    expect(await json(app.request("/api/history"))).toEqual({ messages: [] });
  });

  it("test_streaming_works: a bad request is refused before any stream starts", async () => {
    const { app, log } = setup();
    for (const body of [{}, { message: "   " }, { message: 42 }]) {
      const response = await post(app, "/api/chat", body);
      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toMatch(/json/);
      expect(typeof (await json(response)).error).toBe("string");
    }
    const plain = await app.request("/api/chat", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ message: PROMPT }),
    });
    expect(plain.status).toBe(415);
    expect(log).toHaveLength(0);
  });

  it("test_history_persists: turns are kept, resent, replaced and cleared", async () => {
    const { app, log } = setup();
    expect(await json(app.request("/api/history"))).toEqual({ messages: [] });
    await chat(app, "first question");
    const first = [
      { role: "user", content: "first question" },
      { role: "assistant", content: REPLY },
    ];
    expect(await json(app.request("/api/history"))).toEqual({
      messages: first,
    });

    await chat(app, "second question");
    const sent = log.at(-1)?.body as { system: string; messages: unknown[] };
    expect(sent.messages).toEqual([
      ...first,
      { role: "user", content: "second question" },
    ]);
    expect(typeof sent.system).toBe("string");
    expect(
      ((await json(app.request("/api/history"))).messages as unknown[]).length,
    ).toBe(4);

    const restored = [
      { role: "user", content: "restored" },
      { role: "assistant", content: "from the browser" },
    ];
    expect(
      await json(post(app, "/api/history", { messages: restored })),
    ).toEqual({
      messages: restored,
    });
    expect(await json(app.request("/api/history"))).toEqual({
      messages: restored,
    });

    for (const messages of [
      "not a list",
      [{ role: "system", content: "x" }],
      [{ role: "user", content: 7 }],
    ]) {
      const response = await post(app, "/api/history", { messages });
      expect(response.status).toBe(400);
    }
    expect(await json(app.request("/api/history"))).toEqual({
      messages: restored,
    });

    expect(await json(post(app, "/api/history", { messages: [] }))).toEqual({
      messages: [],
    });
  });

  it("test_history_persists: the history keeps the newest MAX_TURNS turns, dropping the oldest pairs", async () => {
    const { app, log } = setup();
    const full = Array.from({ length: MAX_TURNS }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `turn ${i}`,
    }));
    await expectStatus(
      await post(app, "/api/history", { messages: full }),
      200,
    );
    const over = [...full, { role: "user", content: "one too many" }];
    await expectStatus(
      await post(app, "/api/history", { messages: over }),
      400,
    );

    await chat(app, "one more");
    const history = (await json(app.request("/api/history")))
      .messages as unknown[];
    expect(history).toHaveLength(MAX_TURNS);
    expect(history[0]).toEqual({ role: "user", content: "turn 2" });
    expect(history.slice(-2)).toEqual([
      { role: "user", content: "one more" },
      { role: "assistant", content: REPLY },
    ]);
    // The provider got the capped history plus the new message, never more.
    expect(log.at(-1)?.body.messages).toHaveLength(MAX_TURNS + 1);
    for (let i = 0; i < 3; i++) await chat(app, `again ${i}`);
    const after = (await json(app.request("/api/history"))).messages;
    expect(after).toHaveLength(MAX_TURNS);
    // What GET returns can always be restored (the page does this after a restart).
    await expectStatus(
      await post(app, "/api/history", { messages: after }),
      200,
    );
  });

  it("test_history_persists: a failed reply is reported and not added to the history", async () => {
    const entries = PROVIDERS.map((e) =>
      e.id === "anthropic" ? { ...e, recording: "anthropic-overloaded" } : e,
    );
    const { app } = setup({ entries });
    const list = await chat(app, PROMPT);
    expect(list.at(-1)?.event).toBe("error");
    expect(typeof list.at(-1)?.data.message).toBe("string");
    expect(done(list)).toBeUndefined();
    expect(await json(app.request("/api/history"))).toEqual({ messages: [] });
  });

  it("test_provider_switch_changes_model: each provider and model reaches its own API", async () => {
    const { app, log } = setup();
    const view = await json(app.request("/api/providers"));
    expect(view.provider).toBe("anthropic");
    expect(view.model).toBe("claude-opus-5-5");
    expect((view.providers as { id: string }[]).map((p) => p.id)).toEqual([
      "anthropic",
      "openai",
      "gemini",
      "ollama",
      "openrouter",
    ]);

    const cases: [Record<string, string>, string, string][] = [
      [
        { provider: "openai" },
        "https://api.openai.com/v1/responses",
        "gpt-6.2-astra",
      ],
      [
        { model: "gpt-6-luna" },
        "https://api.openai.com/v1/responses",
        "gpt-6-luna",
      ],
      [
        { provider: "gemini" },
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        "gemini-4-hydrogen",
      ],
      [
        { provider: "ollama" },
        "http://localhost:11434/v1/chat/completions",
        "llama3.2:1b",
      ],
      [
        { provider: "openrouter", model: "~openai/gpt-sol-latest" },
        "https://openrouter.ai/api/v1/chat/completions",
        "~openai/gpt-sol-latest",
      ],
      [
        { provider: "anthropic", model: "claude-haiku-5-5" },
        "https://api.anthropic.com/v1/messages",
        "claude-haiku-5-5",
      ],
    ];
    for (const [selection, url, model] of cases) {
      const selected = await post(app, "/api/providers/select", selection);
      expect(selected.status).toBe(200);
      const after = await json(selected);
      expect(after.model).toBe(model);
      const list = await chat(app, PROMPT);
      expect(text(list)).toBe(REPLY);
      expect(log.at(-1)?.url).toBe(url);
      expect(log.at(-1)?.body.model).toBe(model);
      expect(done(list)?.model).toBe(model);
    }
    expect((await json(app.request("/api/providers"))).provider).toBe(
      "anthropic",
    );
  });

  it("test_provider_switch_changes_model: unknown choices are refused and change nothing", async () => {
    const { app } = setup();
    for (const selection of [
      { provider: "acme" },
      { model: "gpt-6.2-astra" }, // an OpenAI model while Anthropic is chosen
      { provider: "openai", model: "claude-opus-5-5" },
    ]) {
      const response = await post(app, "/api/providers/select", selection);
      expect(response.status).toBe(400);
      expect(typeof (await json(response)).error).toBe("string");
    }
    const view = await json(app.request("/api/providers"));
    expect([view.provider, view.model]).toEqual([
      "anthropic",
      "claude-opus-5-5",
    ]);
  });

  it("test_think_harder_sets_effort: high effort in each API's own field, only where accepted", async () => {
    const { app, log } = setup();
    const effortField: [string, (body: Record<string, unknown>) => unknown][] =
      [
        [
          "anthropic",
          (b) => (b.output_config as Record<string, unknown>)?.effort,
        ],
        ["openai", (b) => (b.reasoning as Record<string, unknown>)?.effort],
        [
          "gemini",
          (b) =>
            (b.generation_config as Record<string, unknown>)?.thinking_level,
        ],
      ];
    for (const [provider, field] of effortField) {
      await post(app, "/api/providers/select", { provider });
      const on = await chat(app, PROMPT, true);
      expect(on[0]?.data.reasoningEffort).toBe("high");
      expect(field(log.at(-1)?.body ?? {})).toBe("high");
      expect(done(on)?.reasoningEffort).toBe("high");
      expect(done(on)?.droppedSettings).toEqual([]);

      const off = await chat(app, PROMPT, false);
      expect(off[0]?.data.reasoningEffort).toBeNull();
      expect(field(log.at(-1)?.body ?? {})).toBeUndefined();
      expect(done(off)?.droppedSettings).toEqual([]);
    }

    // A model without an effort setting: nothing is sent, and the reply says so.
    const view = await json(
      post(app, "/api/providers/select", { provider: "ollama" }),
    );
    const listed = view.providers as ChatbotModule.ProviderView[];
    expect(listed.find((p) => p.id === "anthropic")?.models[0]).toEqual({
      id: "claude-opus-5-5",
      effort: true,
    });
    expect(listed.find((p) => p.id === "ollama")?.models).toEqual([
      { id: "llama3.2:1b", effort: false },
    ]);
    const local = await chat(app, PROMPT, true);
    expect(JSON.stringify(log.at(-1)?.body)).not.toMatch(
      /effort|reasoning|thinking/,
    );
    expect(done(local)?.droppedSettings).toEqual(["reasoningEffort"]);
    expect(done(local)?.reasoningEffort).toBe("high");

    const bad = await post(app, "/api/chat", {
      message: PROMPT,
      thinkHarder: "yes",
    });
    expect(bad.status).toBe(400);
  });

  it("test_local_only_mode_works: only local providers, and no hosted provider is ever called", async () => {
    const hosted: string[] = [];
    const recorded = recordedConnections();
    const tripwire: RegistryModule.Connections = {
      ...recorded,
      transport(entry) {
        if (!isLocal(entry)) {
          return async (request) => {
            hosted.push(request.url);
            throw new Error(`hosted provider called: ${request.url}`);
          };
        }
        return recorded.transport(entry);
      },
    };
    const { app } = setup({ connections: tripwire });

    const view = await json(
      post(app, "/api/providers/select", { localOnly: true }),
    );
    expect(view.localOnly).toBe(true);
    expect(view.provider).toBe("ollama");
    expect((view.providers as { id: string }[]).map((p) => p.id)).toEqual([
      "ollama",
    ]);
    expect((view.providers as { local: boolean }[]).every((p) => p.local)).toBe(
      true,
    );

    for (const provider of ["anthropic", "openai", "gemini", "openrouter"]) {
      const refused = await post(app, "/api/providers/select", { provider });
      expect(refused.status).toBe(403);
    }
    const list = await chat(app, PROMPT, true);
    expect(text(list)).toBe(REPLY);
    expect(recorded.log.map((r) => r.url)).toEqual([
      "http://localhost:11434/v1/chat/completions",
    ]);
    expect(hosted).toEqual([]);

    // Turning it off again lets hosted providers back in.
    const back = await json(
      post(app, "/api/providers/select", { localOnly: false }),
    );
    expect((back.providers as unknown[]).length).toBe(5);
  });

  it("test_local_only_mode_works: LOCAL_ONLY=1 locks the server to this machine", async () => {
    const app = createApp(createService({ LOCAL_ONLY: "1" }));
    const view = await json(app.request("/api/providers"));
    expect([view.localOnly, view.localOnlyLocked, view.provider]).toEqual([
      true,
      true,
      "ollama",
    ]);
    expect(
      (await post(app, "/api/providers/select", { localOnly: false })).status,
    ).toBe(409);
    expect(
      (await post(app, "/api/providers/select", { provider: "openrouter" }))
        .status,
    ).toBe(403);

    // The given guard refuses a remote host even if a hosted provider slipped through.
    const inner = vi.fn();
    await expect(
      localOnly(inner)({
        url: "https://openrouter.ai/api/v1/chat/completions",
        headers: {},
        body: {},
      }),
    ).rejects.toThrow(/local-only/);
    expect(inner).not.toHaveBeenCalled();
  });

  it("test_local_only_mode_works: chat() refuses a hosted provider even if one slipped into the selection", async () => {
    // select() already refuses a hosted provider in local-only mode, so the state below
    // cannot be reached through the API. chat() checks again anyway: defence in depth on
    // a security boundary. This test builds the state directly so the guard is covered.
    const hosted = PROVIDERS.find((e) => !isLocal(e));
    if (!hosted) throw new Error("no hosted provider to slip in");
    const slipped = hosted;
    class SlippedService extends ChatService {
      constructor(connections: RegistryModule.Connections) {
        super({ connections, lockLocalOnly: true });
        this.entry = slipped;
      }
    }
    const recorded = recordedConnections();
    const service = new SlippedService(recorded);
    expect(service.providers().provider).toBe(hosted.id);
    expect(isLocal(hosted)).toBe(false);

    const response = await post(createApp(service), "/api/chat", {
      message: PROMPT,
    });
    await expectStatus(response, 403);
    expect((await json(response)).error).toMatch(/local-only/);
    // Nothing was sent to the hosted provider.
    expect(recorded.log).toHaveLength(0);
  });

  it("test_offline_mode_works: no keys, no network, every provider still answers", async () => {
    const app = createApp(createService({}));
    const view = await json(app.request("/api/providers"));
    expect(view.mode).toBe("recorded");
    const providers = view.providers as {
      id: string;
      available: boolean;
      models: { id: string }[];
    }[];
    expect(providers.every((p) => p.available)).toBe(true);
    for (const p of providers) {
      for (const m of p.models) {
        await post(app, "/api/providers/select", {
          provider: p.id,
          model: m.id,
        });
        const list = await chat(app, PROMPT);
        expect(text(list)).toBe(REPLY);
        expect(done(list)?.model).toBe(m.id);
      }
    }
  });

  it("test_offline_mode_works: a live run without keys offers only what it can reach", async () => {
    const app = createApp(createService({ LIVE: "1" }));
    const view = await json(app.request("/api/providers"));
    expect(view.mode).toBe("live");
    expect(view.provider).toBe("ollama");
    const anthropic = await post(app, "/api/providers/select", {
      provider: "anthropic",
    });
    expect(anthropic.status).toBe(400);
    expect((await json(anthropic)).error).toMatch(/ANTHROPIC_API_KEY/);
  });

  it("test_project_a_offline_acceptance: stream, switch, think harder and local-only, end to end", async () => {
    const app = createApp(createService({}));
    const first = await chat(app, PROMPT);
    expect(text(first)).toBe(REPLY);
    expect(done(first)?.provider).toBe("anthropic");

    await post(app, "/api/providers/select", { provider: "openai" });
    const harder = await chat(app, "think about it", true);
    expect(done(harder)).toMatchObject({
      provider: "openai",
      model: "gpt-6.2-astra",
      reasoningEffort: "high",
      droppedSettings: [],
    });

    const local = await json(
      post(app, "/api/providers/select", { localOnly: true }),
    );
    expect(local.provider).toBe("ollama");
    const last = await chat(app, "and locally?", true);
    expect(done(last)).toMatchObject({
      provider: "ollama",
      droppedSettings: ["reasoningEffort"],
    });
    const history = (await json(app.request("/api/history")))
      .messages as unknown[];
    expect(history).toHaveLength(6);
  });
});

describe("Project A server hygiene", () => {
  it("a request body over MAX_BODY_BYTES is refused with 413, and a full history fits", async () => {
    const { app, log } = setup();
    const big = "x".repeat(MAX_BODY_BYTES);
    for (const path of ["/api/chat", "/api/history", "/api/providers/select"]) {
      const response = await post(app, path, { message: big, messages: [] });
      await expectStatus(response, 413);
      expect(typeof (await json(response)).error).toBe("string");
    }
    expect(log).toHaveLength(0);
    const full = Array.from({ length: MAX_TURNS }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: "é".repeat(8000),
    }));
    await expectStatus(
      await post(app, "/api/history", { messages: full }),
      200,
    );
  });

  it("a message over MAX_MESSAGE characters is refused with 400, and one of exactly MAX_MESSAGE is accepted", async () => {
    const { app, log } = setup();
    // The boundary itself is accepted.
    const exact = await post(app, "/api/chat", {
      message: "x".repeat(MAX_MESSAGE),
    });
    await expectStatus(exact, 200);
    await exact.text();
    expect(log).toHaveLength(1);

    // One character over is refused, and nothing reaches the provider.
    const over = await post(app, "/api/chat", {
      message: "x".repeat(MAX_MESSAGE + 1),
    });
    await expectStatus(over, 400);
    expect(await json(over)).toMatchObject({
      error: `message is longer than ${MAX_MESSAGE} characters`,
    });
    expect(log).toHaveLength(1);

    // The same limit applies to a user turn in a restored history.
    const history = await post(app, "/api/history", {
      messages: [{ role: "user", content: "x".repeat(MAX_MESSAGE + 1) }],
    });
    await expectStatus(history, 400);
    expect(typeof (await json(history)).error).toBe("string");
    await expectStatus(
      await post(app, "/api/history", {
        messages: [{ role: "user", content: "x".repeat(MAX_MESSAGE) }],
      }),
      200,
    );
    // A model's reply has no such limit, so a conversation with a long one comes back.
    const longReply = [
      { role: "user", content: "Explain it in detail" },
      { role: "assistant", content: "x".repeat(MAX_MESSAGE + 1) },
    ];
    const restored = await post(app, "/api/history", { messages: longReply });
    await expectStatus(restored, 200);
    expect((await json(restored)).messages).toEqual(longReply);
  });

  it("MAX_MESSAGE counts characters, not UTF-16 code units: an emoji is one character", async () => {
    const { app, log } = setup();
    // A non-BMP character is one code point but two UTF-16 code units, so this message
    // is 8,000 characters and 16,000 code units. The Python backend counts code points,
    // so both backends accept it and refuse the same 8,001-character message.
    const emoji = "\u{1F600}";
    expect(emoji.length).toBe(2); // UTF-16 code units
    expect([...emoji].length).toBe(1); // code points

    const exact = await post(app, "/api/chat", {
      message: emoji.repeat(MAX_MESSAGE),
    });
    await expectStatus(exact, 200);
    await exact.text();
    expect(log).toHaveLength(1);

    const over = await post(app, "/api/chat", {
      message: emoji.repeat(MAX_MESSAGE + 1),
    });
    await expectStatus(over, 400);
    expect(await json(over)).toMatchObject({
      error: `message is longer than ${MAX_MESSAGE} characters`,
    });
    expect(log).toHaveLength(1);
  });

  it("unknown API paths are a JSON 404 and wrong methods a JSON 405", async () => {
    const { app } = setup();
    const missing = await app.request("/api/nope");
    await expectStatus(missing, 404);
    expect(typeof (await json(missing)).error).toBe("string");
    for (const [method, path] of [
      ["GET", "/api/chat"],
      ["DELETE", "/api/history"],
      ["POST", "/api/providers"],
    ] as const) {
      const wrong = await app.request(path, { method });
      await expectStatus(wrong, 405);
      expect(typeof (await json(wrong)).error).toBe("string");
    }
  });

  it("only this machine's host names are served (DNS rebinding guard)", async () => {
    const service = new ChatService({ connections: recordedConnections() });
    const app = createApp(service, {
      allowedHosts: ["127.0.0.1:8787", "localhost:8787"],
    });
    await expectStatus(
      await app.request("http://127.0.0.1:8787/api/providers"),
      200,
    );
    await expectStatus(
      await app.request("http://localhost:8787/api/providers"),
      200,
    );
    const evil = await app.request("http://evil.example:8787/api/providers");
    await expectStatus(evil, 403);
    expect(typeof (await json(evil)).error).toBe("string");
  });

  it("an unexpected failure is a 500 with a generic message, not the internal detail", async () => {
    const recorded = recordedConnections();
    let broken = false;
    const service = new ChatService({
      connections: {
        ...recorded,
        available: (entry) => {
          if (broken) throw new Error("secret internal detail");
          return recorded.available(entry);
        },
      },
    });
    broken = true;
    const response = await createApp(service).request("/api/providers");
    await expectStatus(response, 500);
    const body = await json(response);
    expect(typeof body.error).toBe("string");
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});

describe("Project A web page", () => {
  it("the page never parses text as HTML", async () => {
    const { app } = setup();
    const script = await (await app.request("/app.js")).text();
    expect(script).not.toMatch(
      /innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment/,
    );
  });

  it("test_accessibility: the served page labels every control and announces the reply", async () => {
    const { app } = setup();
    const page = await app.request("/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toMatch(/text\/html/);
    const html = await page.text();
    expect(html).toMatch(/<html[^>]*\blang="en"/);
    const ids = [
      ...html.matchAll(/<(?:input|select|textarea)\b[^>]*\bid="([^"]+)"/g),
    ].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(5);
    for (const id of ids) {
      expect(html, `label for ${id}`).toMatch(
        new RegExp(`<label[^>]*\\bfor="${id}"`),
      );
    }
    for (const [, attrs, inner] of html.matchAll(
      /<button\b([^>]*)>([\s\S]*?)<\/button>/g,
    )) {
      const named =
        /aria-label="[^"]+"/.test(attrs ?? "") ||
        (inner ?? "").replace(/<[^>]+>/g, "").trim();
      expect(named, `button ${attrs}`).toBeTruthy();
    }
    expect(html).toMatch(/role="log"/);
    expect(html).toMatch(/role="status"/);
    expect(html).not.toMatch(
      /<(?:script|link)\b[^>]*\b(?:src|href)="(?:https?:)?\/\//,
    );
    for (const file of ["app.js", "style.css", "demo-data.js"]) {
      const asset = await app.request(`/${file}`);
      expect(asset.status).toBe(200);
      expect(await asset.text()).not.toMatch(/API_KEY|sk-[A-Za-z0-9]/);
    }
  });

  it("test_responsive: the page scales to the screen and has no fixed wide layout", async () => {
    const { app } = setup();
    const html = await (await app.request("/")).text();
    expect(html).toMatch(
      /<meta name="viewport" content="width=device-width, initial-scale=1">/,
    );
    const css = await (await app.request("/style.css")).text();
    expect(css).toMatch(/@media/);
    // A fixed width (not max-width, not a media query) wider than a phone would scroll.
    for (const [, px] of css.matchAll(
      /(?<![-\w(])(?:min-)?(?:width|inline-size):\s*(\d+)px/g,
    )) {
      expect(Number(px)).toBeLessThanOrEqual(375);
    }
  });

  it("the offline demo page lists the same providers as the server", () => {
    const source = readFileSync(`${WEB_ROOT}/demo-data.js`, "utf8").trim();
    const prefix = "window.CHATBOT_DEMO = ";
    expect(source.startsWith(prefix) && source.endsWith(";")).toBe(true);
    const demo = JSON.parse(source.slice(prefix.length, -1));
    const service = new ChatService({ connections: recordedConnections() });
    expect(demo.providers).toEqual(service.providers().providers);
    for (const entry of PROVIDERS) {
      expect(demo.recordings[entry.id]).toBe(entry.recording);
    }
  });
});
