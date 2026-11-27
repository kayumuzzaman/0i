/**
 * EXAMPLE: the anatomy of a prompt, built with the shared prompt builder.
 *
 * The prompt below is written by hand for this book. It was not captured from
 * a live API and the labels are not a measurement of a real model.
 *
 * Run it:
 *
 *   pnpm exec tsx examples/10/anatomy.ts
 *
 * The Python twin is `code/py/examples/10/anatomy.py`; the two print the same
 * lines, so the recording in `anatomy.txt` holds for both.
 */
import {
  buildPrompt,
  estimateTokens,
  promptHash,
} from "../../shared/prompts/index.ts";

const PARTS = {
  role: "You are the triage assistant for Kestrel, a ticketing system.",
  task: "Read the ticket and return one label: bug, question or feature-request.",
  context:
    "A bug is something that used to work and no longer does. A question asks how to do something. A feature request asks for behaviour that does not exist yet.",
  examples: [
    {
      input: "The export button crashes when I pick a date range.",
      output: "bug (a crash on a working action)",
    },
    {
      input: "How do I add a teammate?",
      output: "question (asks how, nothing broken)",
    },
  ],
  constraints: [
    "Return one label and nothing else.",
    "Return JSON with the keys label, confidence and reason.",
    "If the ticket is ambiguous, pick the label for what the sender is asking for.",
  ],
  outputFormat:
    '{"label": "bug" | "question" | "feature-request", "confidence": 0.0, "reason": "one sentence"}',
};

const PRICE_PER_MILLION_TOKENS = 2.0;

const built = buildPrompt(PARTS, {
  pricePerMillionTokens: PRICE_PER_MILLION_TOKENS,
});

// #region anatomy
console.log(built.text);
console.log("");
console.log("Sections, in the order they were assembled:");
for (const section of built.sections) {
  console.log(`  ${section.name.padEnd(14)} ${section.tokens} tokens`);
}
console.log("");
console.log(`Whole prompt: ${built.tokens} tokens (estimated)`);
console.log(
  `Cost at $${PRICE_PER_MILLION_TOKENS.toFixed(2)} per million input tokens: $${built.estimatedCost.toFixed(6)}`,
);
console.log(`Content hash: ${promptHash(PARTS)}`);
console.log(
  `A blank prompt is ${estimateTokens("")} tokens; the role line alone is ${estimateTokens(PARTS.role)} tokens.`,
);
// #endregion anatomy
