import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  type ChatBackend,
  type ChatTemplate,
  loadTemplates,
  type Message,
  PINNED_OLLAMA_MODEL,
  PROVENANCE,
  pickDevice,
  quantisationData,
  RECORDED_MESSAGES,
  RecordedBrowserModel,
  recordedOllamaTransport,
} from "../chat.ts";
import type * as Solution from "../solution/index.ts";

const {
  renderChatTemplate,
  readOllamaStream,
  OllamaChat,
  BrowserChat,
  compareChats,
} = await load<typeof Solution>("index");
const templates = loadTemplates();

// The three chats below are the ones Transformers' chat-template guide renders (fact ch9-template-examples).
const mistralChat: Message[] = [
  { role: "user", content: "Hello, how are you?" },
  { role: "assistant", content: "I'm doing great. How can I help you today?" },
  { role: "user", content: "I'd like to show off how chat templating works!" },
];

it("checkpoint 1: the Mistral and Zephyr templates reproduce the documented strings", () => {
  expect(
    renderChatTemplate(templates.mistral as ChatTemplate, mistralChat, false),
  ).toBe(
    "<s>[INST] Hello, how are you? [/INST]I'm doing great. How can I help you today?</s> [INST] I'd like to show off how chat templating works! [/INST]",
  );
  expect(
    renderChatTemplate(templates.zephyr as ChatTemplate, mistralChat, false),
  ).toBe(
    "<|user|>\nHello, how are you?</s>\n<|assistant|>\nI'm doing great. How can I help you today?</s>\n<|user|>\nI'd like to show off how chat templating works!</s>\n",
  );
});
it("checkpoint 1: the generation prompt opens an assistant reply, and only when asked for", () => {
  const messages: Message[] = [
    { role: "system", content: "You are a friendly chatbot." },
    { role: "user", content: "Hi there!" },
  ];
  const chatml = templates.chatml as ChatTemplate;
  expect(renderChatTemplate(chatml, messages)).toBe(
    "<|im_start|>system\nYou are a friendly chatbot.<|im_end|>\n<|im_start|>user\nHi there!<|im_end|>\n<|im_start|>assistant\n",
  );
  expect(
    renderChatTemplate(chatml, messages, false).endsWith("<|im_end|>\n"),
  ).toBe(true);
  expect(
    renderChatTemplate(templates.zephyr as ChatTemplate, messages).endsWith(
      "<|assistant|>\n",
    ),
  ).toBe(true);
});
it("checkpoint 1: content is copied verbatim, and bad input throws", () => {
  const chatml = templates.chatml as ChatTemplate;
  const tricky = "price is $& or $1, braces {content} and {x}";
  expect(
    renderChatTemplate(chatml, [{ role: "user", content: tricky }], false),
  ).toBe(`<|im_start|>user\n${tricky}<|im_end|>\n`);
  expect(() => renderChatTemplate(chatml, [])).toThrow(Error);
  expect(() =>
    renderChatTemplate(chatml, [{ role: "tool" as "user", content: "x" }]),
  ).toThrow(Error);
});

const lines = (...events: object[]) => events.map((e) => JSON.stringify(e));
const chunk = (content: string) => ({
  message: { role: "assistant", content },
  done: false,
});
const done = {
  message: { role: "assistant", content: "" },
  done: true,
  done_reason: "stop",
  eval_count: 20,
  eval_duration: 500_000_000,
};

it("checkpoint 2: joins chunks and reads tokens, stop reason and speed from the final line", () => {
  expect(
    readOllamaStream(lines(chunk("Hel"), chunk(""), chunk("lo"), done)),
  ).toEqual({
    text: "Hello",
    chunks: ["Hel", "lo"],
    tokens: 20,
    doneReason: "stop",
    tokensPerSecond: 40,
  });
});
it("checkpoint 2: missing numbers are null, blank lines are ignored", () => {
  const result = readOllamaStream([
    "",
    ...lines(chunk("a"), { done: true }),
    "  ",
  ]);
  expect(result).toEqual({
    text: "a",
    chunks: ["a"],
    tokens: null,
    doneReason: null,
    tokensPerSecond: null,
  });
  expect(
    readOllamaStream(lines({ done: true, eval_count: 5, eval_duration: 0 }))
      .tokensPerSecond,
  ).toBeNull();
});
it("checkpoint 2: malformed, unfinished and over-long streams throw", () => {
  expect(() => readOllamaStream(["{not json"])).toThrow(Error);
  expect(() => readOllamaStream(lines(chunk("a")))).toThrow(/done/);
  expect(() => readOllamaStream([])).toThrow(/done/);
  expect(() => readOllamaStream(lines(done, chunk("late")))).toThrow(Error);
});

it("checkpoint 3: OllamaChat sends the documented request and replays the recording offline", async () => {
  const transport = vi.fn(recordedOllamaTransport);
  const backend = new OllamaChat(transport, PINNED_OLLAMA_MODEL);
  expect(backend.name).toBe(`ollama:${PINNED_OLLAMA_MODEL}`);
  const result = await backend.chat(RECORDED_MESSAGES);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenCalledWith({
    model: PINNED_OLLAMA_MODEL,
    messages: RECORDED_MESSAGES,
    stream: true,
  });
  expect(result.text.startsWith("Quantisation stores")).toBe(true);
  expect(result.doneReason).toBe("stop");
  expect(result.tokensPerSecond).toBeCloseTo(40, 6);
  await expect(
    backend.chat([{ role: "user", content: "unrecorded" }]),
  ).rejects.toThrow("LIVE=1");
});
it("checkpoint 3: BrowserChat loads once, sends the rendered prompt and joins the chunks", async () => {
  const model = new RecordedBrowserModel();
  const chatml = templates.chatml as ChatTemplate;
  const backend = new BrowserChat(
    model,
    chatml,
    "onnx-community/Qwen2.5-0.5B-Instruct",
    { dtype: "q4", device: "wasm" },
  );
  expect(backend.name).toBe("browser:onnx-community/Qwen2.5-0.5B-Instruct");
  const first = await backend.chat(RECORDED_MESSAGES);
  await backend.chat(RECORDED_MESSAGES);
  expect(model.loads).toEqual([
    {
      modelId: "onnx-community/Qwen2.5-0.5B-Instruct",
      options: { dtype: "q4", device: "wasm" },
    },
  ]);
  expect(model.prompts[0]).toBe(
    "<|im_start|>system\nYou are a concise assistant.<|im_end|>\n<|im_start|>user\nIn one sentence, what does quantisation do to a model?<|im_end|>\n<|im_start|>assistant\n",
  );
  expect(first.chunks.length).toBeGreaterThan(1);
  expect(first.text).toBe(first.chunks.join(""));
  expect(first).toMatchObject({
    tokens: null,
    doneReason: null,
    tokensPerSecond: null,
  });
  backend.close();
  expect(model.unloads).toBe(1);
  await backend.chat(RECORDED_MESSAGES);
  expect(model.loads).toHaveLength(2);
});
it("checkpoint 3: BrowserChat does not hide errors", async () => {
  const backend = new BrowserChat(
    new RecordedBrowserModel(),
    templates.chatml as ChatTemplate,
    "m",
  );
  await expect(backend.chat([])).rejects.toThrow(Error);
});

it("checkpoint 4: the same chat through both backends, in order, without a network", async () => {
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("network forbidden"));
  const backends: ChatBackend[] = [
    new OllamaChat(recordedOllamaTransport, PINNED_OLLAMA_MODEL),
    new BrowserChat(
      new RecordedBrowserModel(),
      templates.chatml as ChatTemplate,
      "browser-model",
    ),
  ];
  const rows = await compareChats(backends, RECORDED_MESSAGES);
  expect(rows.map((r) => r.backend)).toEqual([
    `ollama:${PINNED_OLLAMA_MODEL}`,
    "browser:browser-model",
  ]);
  expect(rows[0]).toMatchObject({ tokens: 18, doneReason: "stop" });
  expect(rows[1]).toMatchObject({ tokens: null, doneReason: null });
  expect(rows.every((r) => r.text.length > 0 && r.chunkCount > 1)).toBe(true);
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockRestore();
});
it("checkpoint 4: no backends, or duplicate names, throw before any chat", async () => {
  await expect(compareChats([], RECORDED_MESSAGES)).rejects.toThrow(Error);
  const chat = vi.fn(async () => ({
    text: "",
    chunks: [],
    tokens: null,
    doneReason: null,
    tokensPerSecond: null,
  }));
  const twin: ChatBackend = { name: "same", chat };
  await expect(
    compareChats([twin, { ...twin }], RECORDED_MESSAGES),
  ).rejects.toThrow(Error);
  expect(chat).not.toHaveBeenCalled();
});

it("the recording is labelled EXAMPLE and WebGPU detection follows MDN's two steps", async () => {
  expect(PROVENANCE).toContain("EXAMPLE");
  expect(await pickDevice({})).toBe("wasm");
  expect(await pickDevice({ gpu: { requestAdapter: async () => null } })).toBe(
    "wasm",
  );
  expect(await pickDevice({ gpu: { requestAdapter: async () => ({}) } })).toBe(
    "webgpu",
  );
  expect(
    await pickDevice({
      gpu: {
        requestAdapter: async () => {
          throw new Error("denied");
        },
      },
    }),
  ).toBe("wasm");
});
it("the quantisation data agrees with the sourced facts", () => {
  const facts = JSON.parse(
    readFileSync(
      new URL("../../../../../data/facts.json", import.meta.url),
      "utf8",
    ),
  );
  const text: string = facts["ch9-qwen-onnx-sizes"].value;
  const { onnx_files, weight_fraction_of_bf16 } = quantisationData();
  for (const file of onnx_files)
    expect(text).toContain(file.bytes.toLocaleString("en-US"));
  const bytes = Object.fromEntries(onnx_files.map((f) => [f.dtype, f.bytes]));
  expect(bytes.q4).toBeLessThan(bytes.fp16);
  expect(bytes.fp16).toBeLessThan(bytes.fp32);
  expect(weight_fraction_of_bf16["8"]).toEqual([0.5, 0.5]);
  expect(weight_fraction_of_bf16["4"]).toEqual([0.25, 0.31]);
});
