/**
 * Exercise 27.1: mask the prompt out of the loss.
 *
 * A supervised fine-tuning example is the whole conversation, rendered by the
 * model's own chat template, plus one label per token. A label is the token
 * itself where the model should learn to write it (the assistant's reply),
 * and `IGNORE` (-100, the value PyTorch's cross-entropy skips) everywhere else.
 *
 * `StubTokenizer` stands in for a Hugging Face tokenizer: it has the two
 * methods this exercise needs, `applyChatTemplate(messages, addGenerationPrompt)`
 * and `encode(text)`, and its template is the plain-message branch of
 * Qwen2.5's. Its ids are not Qwen's ids.
 */

export const IGNORE = -100;

const DEFAULT_SYSTEM =
  "You are Qwen, created by Alibaba Cloud. You are a helpful assistant.";
const TOKEN =
  /<\|im_start\|>|<\|im_end\|>|[\p{L}\p{N}_]+|\s|[^\p{L}\p{N}_\s]/gu;

export interface Message {
  role: string;
  content: string;
}

export interface Example {
  inputIds: number[];
  labels: number[];
}

/** The two methods of a Hugging Face tokenizer that the exercise uses. */
export class StubTokenizer {
  vocab = new Map<string, number>([
    ["<|im_start|>", 1],
    ["<|im_end|>", 2],
  ]);

  applyChatTemplate(messages: Message[], addGenerationPrompt = false): string {
    let out = "";
    if (messages[0]?.role !== "system") {
      out += `<|im_start|>system\n${DEFAULT_SYSTEM}<|im_end|>\n`;
    }
    for (const m of messages) {
      out += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`;
    }
    if (addGenerationPrompt) out += "<|im_start|>assistant\n";
    return out;
  }

  encode(text: string): number[] {
    return (text.match(TOKEN) ?? []).map((piece) => {
      if (!this.vocab.has(piece)) this.vocab.set(piece, this.vocab.size + 1);
      return this.vocab.get(piece)!;
    });
  }

  decode(ids: number[]): string {
    const names = new Map([...this.vocab].map(([t, i]) => [i, t]));
    return ids.map((i) => names.get(i)!).join("");
  }
}

/** Render prompt + completion and label only the completion's tokens. */
export function buildExample(
  tokenizer: StubTokenizer,
  prompt: Message[],
  completion: Message[],
): Example {
  const promptText = tokenizer.applyChatTemplate(prompt, true);
  const fullText = tokenizer.applyChatTemplate(
    [...prompt, ...completion],
    false,
  );
  if (!fullText.startsWith(promptText)) {
    throw new Error(
      "the template renders the prompt differently once the reply is added",
    );
  }
  const promptIds = tokenizer.encode(promptText);
  const ids = tokenizer.encode(fullText);
  if (promptIds.some((id, i) => ids[i] !== id)) {
    throw new Error(
      "the prompt's tokens are not a prefix of the full example's tokens",
    );
  }
  const labels = [
    ...promptIds.map(() => IGNORE),
    ...ids.slice(promptIds.length),
  ];
  return { inputIds: ids, labels };
}

/** The share of the example's tokens that the loss is computed on. */
export function trainedFraction(example: Example): number {
  if (example.labels.length === 0) return 0;
  return (
    example.labels.filter((l) => l !== IGNORE).length / example.labels.length
  );
}
