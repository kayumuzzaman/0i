import type {
  BrowserModel,
  ChatBackend,
  ChatResult,
  ChatTemplate,
  LoadOptions,
  Message,
  OllamaTransport,
} from "../chat.ts";

/**
 * Checkpoint 1. Render messages with a template: `template.bos`, then each message through
 * `template.roles[message.role]` (replace `{content}` with the content, character for character:
 * a content such as "$&" or "{x}" must come out unchanged), then `template.generation` only when
 * `addGenerationPrompt` is true.
 * Contract: an empty `messages` list, or a role the template has no format for, throws an Error.
 */
export function renderChatTemplate(
  template: ChatTemplate,
  messages: Message[],
  addGenerationPrompt = true,
): string {
  void [template, messages, addGenerationPrompt];
  throw new Error("Implement lab 09 renderChatTemplate");
}

/**
 * Checkpoint 2. Read an Ollama /api/chat stream: one JSON object per line, blank lines ignored.
 * Every non-final line carries `message.content`; collect the nonempty ones as `chunks`.
 * The final line has `done: true`, `done_reason`, `eval_count` (tokens) and `eval_duration` (nanoseconds).
 * Return text = chunks joined, tokens = eval_count, doneReason = done_reason, and
 * tokensPerSecond = eval_count / (eval_duration / 1e9). Use null for any value the final line lacks;
 * a zero or missing eval_duration gives null, never Infinity.
 * Contract: throw an Error for a line that is not JSON, for a stream that ends without a `done: true`
 * line (the message must contain the word "done"), and for any line after the done line.
 */
export function readOllamaStream(lines: string[]): ChatResult {
  void lines;
  throw new Error("Implement lab 09 readOllamaStream");
}

/**
 * Checkpoint 3a. Ollama behind the common interface. `name` is `ollama:${model}`.
 * `chat` calls the transport once with exactly { model, messages, stream: true } and returns the
 * parsed stream. A transport error propagates unchanged.
 */
export class OllamaChat implements ChatBackend {
  readonly name: string;
  constructor(
    readonly transport: OllamaTransport,
    readonly model: string,
  ) {
    this.name = `ollama:${model}`;
  }
  async chat(messages: Message[]): Promise<ChatResult> {
    void [this.transport, messages];
    throw new Error("Implement lab 09 OllamaChat.chat");
  }
}

/**
 * Checkpoint 3b. The in-browser model behind the same interface. `name` is `browser:${modelId}`.
 * The first `chat` loads the model (`model.load(modelId, options)`); later calls reuse it.
 * Each call renders the messages with `renderChatTemplate(template, messages, true)`, collects the
 * chunks that `model.generate(prompt)` yields, and returns text = chunks joined, tokens, doneReason and
 * tokensPerSecond all null. `close()` calls `model.unload()` and the next `chat` loads again.
 * Errors (an empty message list, a failing generate) propagate unchanged.
 */
export class BrowserChat implements ChatBackend {
  readonly name: string;
  constructor(
    readonly model: BrowserModel,
    readonly template: ChatTemplate,
    readonly modelId: string,
    readonly options?: LoadOptions,
  ) {
    this.name = `browser:${modelId}`;
  }
  async chat(messages: Message[]): Promise<ChatResult> {
    void [this.model, this.template, this.options, messages];
    throw new Error("Implement lab 09 BrowserChat.chat");
  }
  close(): void {
    throw new Error("Implement lab 09 BrowserChat.close");
  }
}

export type Comparison = {
  backend: string;
  text: string;
  chunkCount: number;
  tokens: number | null;
  doneReason: string | null;
};
/**
 * Checkpoint 4. Send the same messages to each backend, one after the other and in the order given,
 * and return one row per backend: { backend: name, text, chunkCount: chunks.length, tokens, doneReason }.
 * Contract: an empty backend list, or two backends with the same name, throws an Error before any chat.
 */
export async function compareChats(
  backends: ChatBackend[],
  messages: Message[],
): Promise<Comparison[]> {
  void [backends, messages];
  throw new Error("Implement lab 09 compareChats");
}
