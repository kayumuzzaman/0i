/**
 * Regenerate `rewrites.json`, the recorded query rewrites for the corpus.
 *
 * Run it with `pnpm exec tsx labs/15/make-rewrites.ts` from `code/ts`. It
 * writes `code/ts/labs/15/rewrites.json`, which both language tracks read.
 *
 * ## What these rewrites are
 *
 * For each of the 100 labelled questions the fixture records two rewrites:
 *
 * - **Multi-query**: the question asked a second way, with a fixed
 *   "according to the docs" frame.
 * - **HyDE**: the exact instruction-following prompt and the hypothetical
 *   document it returned. The prompt contains the **question only**. The
 *   response is a declarative passage about the question's topic, replayed
 *   from the fixture so the lab needs no live model call.
 *
 * ## The gold-answer rule (R28, R29)
 *
 * Neither generator reads `reference_answer`. A real HyDE prompt that asked
 * for the answer would simply quote the gold — the gold is a verbatim quote
 * of the answer document — which leaked the answer document's wording into a
 * search query, including on the held-out test split. The prompt here asks
 * for a *topic passage*, and the recorded response is built only from the
 * question's own content words. A checkpoint test asserts that no rewrite
 * quotes the gold answer.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const QUESTIONS_FILE = new URL(
  "../../../shared/kestrel/full/questions.jsonl",
  import.meta.url,
);

/** The instruction sent to the recorded instruction-following HyDE step. */
export const HYDE_INSTRUCTION =
  "Write a short hypothetical Kestrel documentation passage about the topic of this question. State it as a declarative sentence. Do not quote an answer.";

/** The exact question-only prompt, kept in the fixture for inspection. */
export function hydePrompt(question: string): string {
  return `${HYDE_INSTRUCTION}\n\nQuestion: ${question}`;
}

/** Interrogative scaffolding, dropped from the topic passage. */
const STOPWORDS = new Set([
  "what",
  "which",
  "when",
  "where",
  "who",
  "whom",
  "whose",
  "how",
  "why",
  "is",
  "are",
  "was",
  "were",
  "do",
  "does",
  "did",
  "can",
  "may",
  "must",
  "should",
  "would",
  "could",
  "will",
  "shall",
  "of",
  "the",
  "a",
  "an",
  "to",
  "for",
  "in",
  "on",
  "at",
  "by",
  "with",
  "from",
  "and",
  "or",
  "be",
  "it",
  "its",
  "that",
  "this",
  "as",
  "about",
  "according",
  "kestrel",
  "docs",
  "documentation",
  "platform",
  "document",
  "documents",
  "user",
  "users",
]);

/**
 * The recorded hypothetical passage.
 *
 * Built from the question's content words only: it names the topic without
 * quoting the gold answer. It is a declarative sentence, so the shape of the
 * HyDE pipeline (search with a statement, not a question) is real, while the
 * recording stays offline and leak-free.
 */
export function hypothetical(question: string): string {
  const body = (question.split(/\?\s*Also,/)[0] ?? question).replace(/\?/g, "");
  const words = (body.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (word) => !STOPWORDS.has(word),
  );
  const topic = words.slice(0, 12).join(" ") || "the stated topic";
  return `A hypothetical Kestrel documentation passage about ${topic} states the relevant rule.`;
}

/** The multi-query paraphrase: the question asked a second way. */
function paraphrase(question: string): string {
  const body = (question.split(/\?\s*Also,/)[0] ?? question).trim();
  return `According to the Kestrel docs, ${body.charAt(0).toLowerCase()}${body.slice(1)}`;
}

function main(): void {
  // Only the question id, text and split are read. The full question file also
  // carries `reference_answer`; it is deliberately not destructured, so no
  // label text can reach a rewrite or a prompt.
  const rows: { id: string; question: string; split: string }[] = [];
  for (const line of readFileSync(QUESTIONS_FILE, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const row = JSON.parse(trimmed) as {
      id: string;
      question: string;
      split: string;
    };
    rows.push({ id: row.id, question: row.question, split: row.split });
  }
  const questions: Record<string, unknown> = {};
  for (const row of rows) {
    questions[row.id] = {
      question: row.question,
      split: row.split,
      multiQuery: paraphrase(row.question),
      hydePrompt: hydePrompt(row.question),
      hyde: hypothetical(row.question),
    };
  }
  const payload = {
    _comment:
      "Recorded question-only rewrites for the corpus's 100 labelled Kestrel questions: a framed multi-query paraphrase and a recorded instruction-following HyDE step. The HyDE prompt holds the instruction and the question only, and the recorded response is a topic passage built from the question's own words. No reference_answer is read by this generator and no live model wrote these. Read by both language tracks.",
    _checked: "2026-11-25",
    _hydeInstruction: HYDE_INSTRUCTION,
    questions,
  };
  const target = fileURLToPath(new URL("./rewrites.json", import.meta.url));
  writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`wrote ${target}: ${rows.length} questions`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
