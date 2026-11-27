/**
 * Lab 07: a streaming command-line chat over any provider.
 *
 *   pnpm exec tsx labs/07/chat.ts openai                 # by hand, your starter, offline
 *   pnpm exec tsx labs/07/chat.ts openai-sdk --solution  # the official SDK, reference code
 *   pnpm exec tsx labs/07/chat.ts langchain              # a LangChain chat model
 *   LIVE=1 pnpm exec tsx labs/07/chat.ts anthropic       # a real call (needs a key)
 *
 * Offline, every reply is an EXAMPLE recording (LangChain: its fake chat model replaying
 * the same text), whatever you type. Type /quit or press Ctrl-D to leave.
 */
import { createInterface } from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import OpenAI from "openai";
import * as solutionKit from "./solution/chatkit.ts";
import * as solution from "./solution/providers.ts";
import * as solutionSdk from "./solution/sdk.ts";
import * as starterKit from "./starter/chatkit.ts";
import * as starter from "./starter/providers.ts";
import * as starterSdk from "./starter/sdk.ts";

const NAMES = [
  "anthropic",
  "openai",
  "gemini",
  "compatible",
  "anthropic-sdk",
  "openai-sdk",
  "gemini-sdk",
  "langchain",
] as const;
const args = process.argv.slice(2);
const useSolution = args.includes("--solution");
const name = args.find((a) => a !== "--solution") ?? "anthropic";
if (!(NAMES as readonly string[]).includes(name) || args.length > 2) {
  console.error(`usage: chat.ts [${NAMES.join("|")}] [--solution]`);
  process.exit(2);
}
const live = process.env.LIVE === "1";
const lib = useSolution ? solution : starter;
const sdk = useSolution ? solutionSdk : starterSdk;
const kit = useSolution ? solutionKit : starterKit;

async function langChainModel(): Promise<solutionKit.LangChainLike> {
  if (!live) return new FakeListChatModel({ responses: [replyText()] });
  // Install langchain and @langchain/anthropic yourself first; the book does not.
  const moduleName = "langchain";
  const { initChatModel } = await import(moduleName);
  return initChatModel(
    process.env.LANGCHAIN_MODEL ?? "anthropic:claude-opus-5-5",
  );
}

/** The recorded reply, so the offline LangChain run says the same as the others. */
function replyText(): string {
  return (kit.STREAMS.streams.anthropic?.events ?? [])
    .map(
      ({ data }) => (data as { delta?: { text?: string } }).delta?.text ?? "",
    )
    .join("");
}

async function makeProvider(): Promise<solutionKit.Provider> {
  if (name === "langchain")
    return new lib.LangChainProvider(await langChainModel());
  if (name.endsWith("-sdk")) {
    // Offline, the SDK's own fetch hook replays the recording; live, the SDK reads its key.
    const fetch = live
      ? undefined
      : kit.recordedFetch(name.replace("-sdk", ""));
    const offline = live
      ? {}
      : { apiKey: "recorded-placeholder", fetch, maxRetries: 0 };
    if (name === "anthropic-sdk")
      return new sdk.AnthropicSdkProvider(new Anthropic(offline));
    if (name === "openai-sdk")
      return new sdk.OpenAISdkProvider(new OpenAI(offline));
    return new sdk.GeminiSdkProvider(
      new GoogleGenAI(
        live ? {} : { apiKey: "recorded-placeholder", httpOptions: { fetch } },
      ),
    );
  }
  // Offline, the recording needs no key; live, each provider reads its own variable.
  const init = live ? {} : { transport: kit.recordedTransport(name) };
  switch (name) {
    case "anthropic":
      return new lib.AnthropicProvider(init);
    case "openai":
      return new lib.OpenAIProvider(init);
    case "gemini":
      return new lib.GeminiProvider(init);
    default:
      return new lib.CompatibleProvider(init);
  }
}

const provider = await makeProvider();
console.log(live ? `LIVE ${name}` : `${name}: ${kit.STREAMS.provenance}`);
const history: solutionKit.Message[] = [];
const terminal = createInterface({ input: process.stdin });
process.stdout.write("you> ");
for await (const line of terminal) {
  if (line.trim() === "/quit") break;
  if (!line.trim()) {
    process.stdout.write("you> ");
    continue;
  }
  history.push({ role: "user", content: line });
  process.stdout.write("model> ");
  let reply = "";
  try {
    for await (const chunk of provider.streamChat(history)) {
      if (chunk.type === "text") {
        process.stdout.write(chunk.text); // print each piece the moment it arrives
        reply += chunk.text;
      } else if (chunk.type === "tool_call") {
        process.stdout.write(`\n[tool call ${chunk.name} ${chunk.arguments}]`);
      } else {
        const { stopReason, usage } = chunk.result;
        process.stdout.write(
          `\n[${stopReason} · ${usage.inputTokens} in · ${usage.outputTokens} out]\n`,
        );
      }
    }
    history.push({ role: "assistant", content: reply });
  } catch (error) {
    history.pop(); // the turn failed: do not keep a question without its answer
    process.stdout.write(
      `\nerror: ${error instanceof Error ? error.message : error}\n`,
    );
  }
  process.stdout.write("you> ");
}
terminal.close();
process.stdout.write("\n");
