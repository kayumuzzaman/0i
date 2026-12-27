/**
 * The lab's own glue: build the triage prompt, replay the recorded tickets,
 * score the answers and print a report.
 *
 * This file is the same in the starter and the solution: the difference is in
 * `prompt.ts` and `metrics.ts`, which the starter leaves for you to fill in and
 * the solution fills in from the shared layer.
 */

import { liveProvider } from "../../../shared/live/index.ts";
import {
  accuracy,
  confusionMatrix,
  f1,
  type PredictionPair,
  precision,
  recall,
} from "./metrics.ts";
import { buildPrompt, type PromptParts, PromptRegistry } from "./prompt.ts";
import {
  CLASSES,
  type Classification,
  classify,
  POSITIVE_CLASS,
  PROVENANCE,
  parseStructuredOutput,
  TICKETS,
} from "./triage.ts";

/** The price the lab uses to price a prompt: $2.00 per million input tokens. */
export const PRICE_PER_MILLION_TOKENS = 2.0;

/** The prompt the lab builds. The parts are the book's worked example. */
export const TRIAGE_PROMPT: PromptParts = {
  role: "You are the triage assistant for Kestrel, a ticketing system.",
  task: "Read the ticket and return one label: bug, question or feature-request.",
  context:
    "A bug is something that used to work and no longer does. A question asks how to do something. A feature request asks for behaviour that does not exist yet.",
  examples: [
    {
      input: "The export button crashes when I pick a date range.",
      output: "bug",
      note: "a crash on a working action",
    },
    {
      input: "How do I add a teammate?",
      output: "question",
      note: "asks how, nothing broken",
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

/** The JSON schema a live model is asked to answer with. */
export const CLASSIFICATION_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["label", "confidence", "reason"],
  properties: {
    label: { type: "string", enum: ["bug", "question", "feature-request"] },
    confidence: { type: "number" },
    reason: { type: "string" },
  },
};

/**
 * Offline: the recorded reply. With `LIVE=1`: the triage prompt, sent to a local
 * model, and its reply parsed by the same strict parser. A reply the parser
 * refuses stops the run with the parser's message: that is the model
 * misbehaving, and the message says how.
 */
export function classifyTicket(text: string): Classification {
  const live = liveProvider();
  if (!live) return classify(text);
  const built = buildPrompt(TRIAGE_PROMPT);
  const reply = live.chatSync(
    [
      { role: "system", content: built.text },
      { role: "user", content: text },
    ],
    {
      structuredOutput: {
        name: "classification",
        schema: CLASSIFICATION_SCHEMA,
      },
    },
  );
  return parseStructuredOutput(reply.text);
}

/** The pairs the classifier produced, one per recorded ticket. */
export function scorePairs(): PredictionPair[] {
  return TICKETS.map((ticket) => ({
    predicted: classifyTicket(ticket.text).label,
    actual: ticket.label,
  }));
}

/** A report of how the classifier did, in the numbers the chapter quotes. */
export type Report = {
  /** How many tickets were scored. */
  total: number;
  /** The fraction the model got right. */
  accuracy: number;
  /** Precision for the positive class. */
  precision: number;
  /** Recall for the positive class. */
  recall: number;
  /** The F1 score for the positive class. */
  f1: number;
  /** The confusion matrix, with the true labels down the rows. */
  matrix: ReturnType<typeof confusionMatrix>;
};

/** Score the recorded tickets. */
export function report(): Report {
  const pairs = scorePairs();
  return {
    total: pairs.length,
    accuracy: accuracy(pairs),
    precision: precision(pairs, POSITIVE_CLASS),
    recall: recall(pairs, POSITIVE_CLASS),
    f1: f1(pairs, POSITIVE_CLASS),
    matrix: confusionMatrix(pairs, CLASSES),
  };
}

/**
 * Register the triage prompt twice: once as version 1 and once as version 2,
 * with one extra constraint. The registry keeps both, so a ticket can be
 * re-triaged with the older prompt and the difference measured.
 */
export function buildRegistry(): PromptRegistry {
  const registry = new PromptRegistry();
  registry.register("triage", TRIAGE_PROMPT);
  registry.register("triage", {
    ...TRIAGE_PROMPT,
    constraints: [
      ...(TRIAGE_PROMPT.constraints ?? []),
      "Never answer with a label that is not in the list.",
    ],
  });
  return registry;
}

/** The whole lab, in one object, so the command line can print it. */
export function runLab(): {
  prompt: ReturnType<typeof buildPrompt>;
  report: Report;
  versions: { id: string; version: number; hash: string }[];
} {
  const prompt = buildPrompt(TRIAGE_PROMPT, {
    pricePerMillionTokens: PRICE_PER_MILLION_TOKENS,
  });
  const registry = buildRegistry();
  return {
    prompt,
    report: report(),
    versions: registry.list("triage").map(({ id, version, hash }) => ({
      id,
      version,
      hash,
    })),
  };
}

/** Where the recordings came from. */
export const RECORDINGS = PROVENANCE;
