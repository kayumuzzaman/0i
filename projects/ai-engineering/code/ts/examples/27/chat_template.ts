/**
 * Chapter 27's chat-template example: one Kestrel ticket, turned into training text.
 *
 * A chat model was trained on text laid out by its own *chat template*: the
 * markers between turns, the newlines, and a default system prompt when you
 * give none. Fine-tuning text has to be laid out the same way, or the model
 * learns a format it will never be shown at inference. In real code the
 * template comes from the model's tokenizer (`apply_chat_template` in Python's
 * `transformers`). This example cannot load a tokenizer, so it uses a stub of
 * one template: the plain-message branch of the Qwen2.5 template, as published
 * in `Qwen/Qwen2.5-0.5B-Instruct`'s `tokenizer_config.json` (checked
 * 27 December 2026). The stub knows no tools and no images.
 *
 * It prints the rendered ticket, which tokens the loss is computed on (the
 * prompt-completion split TRL's SFTTrainer uses), and two mistakes, measured.
 * The token counts come from a stub tokenizer, not Qwen's byte-pair
 * tokenizer, so they show the proportions, not Qwen's counts.
 *
 * Run it with `pnpm exec tsx examples/27/chat_template.ts`. The output is
 * recorded in `chat_template.txt`, and the Python twin prints the same lines.
 */

import { readFileSync } from "node:fs";

const TICKETS = new URL(
  "../../../shared/kestrel/full/tickets.jsonl",
  import.meta.url,
);

type Message = { role: string; content: string };

// #region template
/** What the Qwen2.5 template inserts when the conversation has no system turn. */
const DEFAULT_SYSTEM =
  "You are Qwen, created by Alibaba Cloud. You are a helpful assistant.";

/** The plain-message branch of the Qwen2.5 chat template. */
function render(messages: Message[], addGenerationPrompt: boolean): string {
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

/**
 * A stub tokenizer: the two markers whole, then words, single whitespace
 * characters and single punctuation marks. Real tokenizers are byte-pair.
 */
const TOKEN =
  /<\|im_start\|>|<\|im_end\|>|[\p{L}\p{N}_]+|\s|[^\p{L}\p{N}_\s]/gu;

function tokenize(text: string): string[] {
  return text.match(TOKEN) ?? [];
}
// #endregion template

const SYSTEM =
  "You triage Kestrel support tickets. Reply with one JSON object with the " +
  "keys category, priority and route, and nothing else.";

type Ticket = {
  id: string;
  split: string;
  subject: string;
  body: string;
  labels: { category: string; priority: string; route: string };
};

function firstTrainTicket(): Ticket {
  for (const line of readFileSync(TICKETS, "utf8").split("\n")) {
    if (line.trim() && !line.startsWith("#")) {
      const row = JSON.parse(line) as Ticket;
      if (row.split === "train") return row;
    }
  }
  throw new Error("no train ticket");
}

/** A ticket as a prompt (system + user) and a completion (assistant). */
function toMessages(ticket: Ticket): [Message[], Message[]] {
  const { category, priority, route } = ticket.labels;
  const answer = JSON.stringify({ category, priority, route });
  const prompt = [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content: `Subject: ${ticket.subject}\n\n${ticket.body}`,
    },
  ];
  return [prompt, [{ role: "assistant", content: answer }]];
}

function main(): void {
  const ticket = firstTrainTicket();
  const [prompt, completion] = toMessages(ticket);

  // #region split
  const full = render([...prompt, ...completion], false);
  const prefix = render(prompt, true);
  if (!full.startsWith(prefix)) {
    throw new Error("the full render does not start with the prompt render");
  }
  const target = full.slice(prefix.length);
  const tokens = tokenize(full);
  const trained = tokenize(target);
  // #endregion split

  console.log(
    `Ticket ${ticket.id} (${ticket.split} split), rendered with the Qwen2.5 template:`,
  );
  console.log("-".repeat(60));
  process.stdout.write(full);
  console.log("-".repeat(60));
  console.log(`Tokens in the example (stub tokenizer): ${tokens.length}`);
  const shown = target.replaceAll("\n", "\\n");
  console.log(
    `Tokens the loss is computed on: ${trained.length}, the text ${shown}`,
  );
  console.log(
    `Share of tokens that are trained: ${((100 * trained.length) / tokens.length).toFixed(1)}%`,
  );
  console.log();

  // #region mistakes
  // Mistake 1: hand-written ChatML, with no system turn and no newline after
  // each closing marker. The model is then trained on one layout and served
  // (through apply_chat_template) with another.
  const userOnly = [prompt[1]!, completion[0]!];
  const hand = userOnly
    .map((m) => `<|im_start|>${m.role}\n${m.content}<|im_end|>`)
    .join("");
  const served = render(userOnly, false);
  let at = 0;
  while (hand[at] === served[at]) at++;
  console.log("Mistake 1: hand-written ChatML with no system turn");
  console.log(
    `  the template's text and the hand-written text part at character ${at}`,
  );
  console.log(`  template: ${JSON.stringify(served.slice(at, at + 30))}`);
  console.log(`  by hand:  ${JSON.stringify(hand.slice(at, at + 30))}`);

  // Mistake 2: the loss on every token. Most of the gradient then teaches the
  // model to predict the system prompt and the ticket, not the answer.
  console.log("Mistake 2: computing the loss on every token");
  const wasted = tokens.length - trained.length;
  console.log(
    `  ${wasted} of the ${tokens.length} tokens are prompt, so ${((100 * wasted) / tokens.length).toFixed(1)}% of`,
  );
  console.log("  the loss would go on predicting the prompt, not the answer");
  // #endregion mistakes
}

main();
