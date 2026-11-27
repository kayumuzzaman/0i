import type {
  BrowserModel,
  ChatBackend,
  ChatResult,
  ChatTemplate,
  LoadOptions,
  Message,
  OllamaTransport,
} from "../chat.ts";

export function renderChatTemplate(
  template: ChatTemplate,
  messages: Message[],
  addGenerationPrompt = true,
): string {
  if (messages.length === 0) throw new Error("messages must not be empty");
  const parts = messages.map((message) => {
    const format = template.roles[message.role];
    if (typeof format !== "string")
      throw new Error(
        `template ${template.name} has no format for role ${message.role}`,
      );
    // split/join, not replace(): replace() would read "$&" in the content as a pattern.
    return format.split("{content}").join(message.content);
  });
  return (
    template.bos +
    parts.join("") +
    (addGenerationPrompt ? template.generation : "")
  );
}

export function readOllamaStream(lines: string[]): ChatResult {
  const chunks: string[] = [];
  let final: Record<string, unknown> | undefined;
  for (const [index, line] of lines.entries()) {
    if (line.trim() === "") continue;
    if (final) throw new Error(`line ${index + 1} comes after the done line`);
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      throw new Error(`line ${index + 1} is not JSON`);
    }
    if (!event || typeof event !== "object" || Array.isArray(event))
      throw new Error(`line ${index + 1} is not a JSON object`);
    const record = event as Record<string, unknown>;
    if (record.done === true) {
      final = record;
      continue;
    }
    const message = record.message as { content?: unknown } | undefined;
    if (typeof message?.content === "string" && message.content !== "")
      chunks.push(message.content);
  }
  if (!final) throw new Error("stream ended before a done line");
  const tokens = typeof final.eval_count === "number" ? final.eval_count : null;
  const duration =
    typeof final.eval_duration === "number" ? final.eval_duration : 0;
  return {
    text: chunks.join(""),
    chunks,
    tokens,
    doneReason:
      typeof final.done_reason === "string" ? final.done_reason : null,
    tokensPerSecond:
      tokens !== null && duration > 0 ? tokens / (duration / 1e9) : null,
  };
}

export class OllamaChat implements ChatBackend {
  readonly name: string;
  constructor(
    readonly transport: OllamaTransport,
    readonly model: string,
  ) {
    this.name = `ollama:${model}`;
  }
  async chat(messages: Message[]): Promise<ChatResult> {
    return readOllamaStream(
      await this.transport({ model: this.model, messages, stream: true }),
    );
  }
}

export class BrowserChat implements ChatBackend {
  readonly name: string;
  private loaded = false;
  constructor(
    readonly model: BrowserModel,
    readonly template: ChatTemplate,
    readonly modelId: string,
    readonly options?: LoadOptions,
  ) {
    this.name = `browser:${modelId}`;
  }
  async chat(messages: Message[]): Promise<ChatResult> {
    const prompt = renderChatTemplate(this.template, messages, true);
    if (!this.loaded) {
      await this.model.load(this.modelId, this.options);
      this.loaded = true;
    }
    const chunks: string[] = [];
    for await (const chunk of this.model.generate(prompt)) chunks.push(chunk);
    return {
      text: chunks.join(""),
      chunks,
      tokens: null,
      doneReason: null,
      tokensPerSecond: null,
    };
  }
  close(): void {
    this.model.unload();
    this.loaded = false;
  }
}

export type Comparison = {
  backend: string;
  text: string;
  chunkCount: number;
  tokens: number | null;
  doneReason: string | null;
};
export async function compareChats(
  backends: ChatBackend[],
  messages: Message[],
): Promise<Comparison[]> {
  if (backends.length === 0) throw new Error("need at least one backend");
  const names = backends.map((b) => b.name);
  if (new Set(names).size !== names.length)
    throw new Error("backend names must be unique");
  const rows: Comparison[] = [];
  for (const backend of backends) {
    const result = await backend.chat(messages);
    rows.push({
      backend: backend.name,
      text: result.text,
      chunkCount: result.chunks.length,
      tokens: result.tokens,
      doneReason: result.doneReason,
    });
  }
  return rows;
}
