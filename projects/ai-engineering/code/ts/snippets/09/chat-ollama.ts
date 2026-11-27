// biome-ignore-all format: the "snippet" region is the exact call shown in chapter 9
/**
 * Chapter 9, section 9.7: the LangChain ChatOllama shape from the page, made
 * runnable offline. With LIVE unset, ChatOllama is a stand-in that returns the
 * chapter's recorded reply; with LIVE=1 and @langchain/ollama installed it is
 * the real class and talks to a local Ollama server.
 */
import { readFileSync } from "node:fs";

const DATA = new URL(
  "../../../../assets/data/chapter09-recording.json",
  import.meta.url,
);
const recording = JSON.parse(readFileSync(DATA, "utf8")) as {
  ollama_lines: string[];
};
const recordedText = recording.ollama_lines
  .map((line) => {
    const event = JSON.parse(line) as {
      done?: boolean;
      message?: { content?: string };
    };
    return event.done ? "" : (event.message?.content ?? "");
  })
  .join("");

type OllamaChatModel = new (options: {
  model: string;
  baseUrl?: string;
}) => { invoke(prompt: string): Promise<{ content: string }> };

class RecordedChatOllama {
  async invoke(_prompt: string): Promise<{ content: string }> {
    return { content: recordedText };
  }
}

const moduleName = "@langchain/ollama";
const ChatOllama: OllamaChatModel =
  process.env.LIVE === "1"
    ? (await import(moduleName)).ChatOllama
    : RecordedChatOllama;

// #region snippet
// import { ChatOllama } from "@langchain/ollama";   // install separately for a live run
const llm = new ChatOllama({ model: "llama3.2:1b", baseUrl: "http://127.0.0.1:11434" });
const reply = await llm.invoke("In one sentence, what does quantisation do to a model?");
console.log(reply.content);
// #endregion snippet

if (process.env.LIVE !== "1") {
  console.log("EXAMPLE: recorded reply; no Ollama server was contacted");
}
