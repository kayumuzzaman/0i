/**
 * Chapter 7, "The LangChain way": the page's chat-model call, made runnable
 * offline. With LIVE unset, initChatModel resolves to the book's fake chat
 * model replaying the EXAMPLE recording; with LIVE=1 and the packages
 * installed, it resolves to LangChain's real initChatModel.
 */
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { STREAMS } from "../../labs/07/solution/chatkit.ts";

const recorded = (STREAMS.streams.anthropic?.events ?? [])
  .map(({ data }) => (data as { delta?: { text?: string } }).delta?.text ?? "")
  .join("");

// LangChain's stream() returns a *promise* of an async iterable; the page awaits it.
type ChatModel = {
  stream(prompt: string): Promise<AsyncIterable<{ text: string }>>;
};

async function initChatModel(_model: string): Promise<ChatModel> {
  if (process.env.LIVE === "1") {
    const moduleName = "langchain";
    const real: { initChatModel(model: string): Promise<ChatModel> } =
      await import(moduleName);
    return real.initChatModel(_model);
  }
  return new FakeListChatModel({ responses: [recorded] });
}

// #region snippet
// pnpm add langchain @langchain/anthropic   (pin the versions you install)
// import { initChatModel } from "langchain";   // the live import (LIVE=1)
const model = await initChatModel("anthropic:claude-opus-5-5");
for await (const chunk of await model.stream("Why pin a model version?")) {
  process.stdout.write(chunk.text);
}
// #endregion snippet
