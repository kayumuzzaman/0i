/** One reply, four wire formats: replay each EXAMPLE recording through its provider. */
import {
  type ChatChunk,
  parseSse,
  recordedTransport,
  STREAMS,
  toSse,
} from "../../labs/07/solution/chatkit.ts";
import {
  AnthropicProvider,
  CompatibleProvider,
  GeminiProvider,
  OpenAIProvider,
} from "../../labs/07/solution/providers.ts";

const ask = [{ role: "user" as const, content: STREAMS.prompt }];
const init = (name: string) => ({ transport: recordedTransport(name) });
const providers = [
  new AnthropicProvider(init("anthropic")),
  new OpenAIProvider(init("openai")),
  new GeminiProvider(init("gemini")),
  new CompatibleProvider(init("compatible")),
];

async function* once(text: string): AsyncIterable<string> {
  yield text;
}

for (const provider of providers) {
  // #region consume
  let pieces = 0;
  let final: Extract<ChatChunk, { type: "done" }> | undefined;
  for await (const chunk of provider.streamChat(ask)) {
    if (chunk.type === "text") pieces += 1;
    else if (chunk.type === "done") final = chunk;
  }
  // #endregion consume
  let events = 0;
  const recording = STREAMS.streams[provider.id];
  for await (const _ of parseSse(once(toSse(recording?.events ?? []))))
    events += 1;
  const r = final?.result;
  console.log(
    `${provider.id.padEnd(10)} ${String(events).padStart(2)} events  ${pieces} text pieces  ` +
      `stop ${r?.stopReason} (${r?.providerStopReason})  in ${r?.usage.inputTokens} out ${r?.usage.outputTokens}`,
  );
}
