import {
  type ChatBackend,
  liveOllamaTransport,
  loadTemplates,
  PINNED_OLLAMA_MODEL,
  PROVENANCE,
  RECORDED_MESSAGES,
  RecordedBrowserModel,
  recordedOllamaTransport,
} from "./chat.ts";

const args = process.argv.slice(2);
if (args.some((x) => x !== "--solution") || args.length > 1)
  throw new Error("usage: run.ts [--solution]");
const { BrowserChat, OllamaChat, compareChats } = args.includes("--solution")
  ? await import("./solution/index.ts")
  : await import("./starter/index.ts");

const live = process.env.LIVE === "1";
const ollamaModel = process.env.OLLAMA_MODEL ?? PINNED_OLLAMA_MODEL;
if (live) {
  console.log(
    `LIVE ollama: ${ollamaModel}; the browser side still replays the recording (a browser runs it, not Node)`,
  );
} else {
  console.log(PROVENANCE);
}
const backends: ChatBackend[] = [
  new OllamaChat(
    live ? liveOllamaTransport() : recordedOllamaTransport,
    ollamaModel,
  ),
  new BrowserChat(
    new RecordedBrowserModel(),
    loadTemplates().chatml,
    "onnx-community/Qwen2.5-0.5B-Instruct",
    {
      dtype: "q4",
      device: "webgpu",
    },
  ),
];
try {
  for (const row of await compareChats(backends, RECORDED_MESSAGES)) {
    console.log(
      `${row.backend}  chunks=${row.chunkCount}  tokens=${row.tokens ?? "-"}  done=${row.doneReason ?? "-"}`,
    );
    console.log(`  ${row.text}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
}
