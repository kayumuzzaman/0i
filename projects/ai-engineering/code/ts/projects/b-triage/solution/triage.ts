/**
 * Project B's reference solution: the triage service.
 *
 * A `TriageService` takes a ticket, builds a prompt from a **versioned**
 * template, calls the provider with structured output, and returns the
 * classification as four **separate** fields: `category`, `priority`, `route`
 * and `confidence`.
 *
 * ## What this project borrows from the shared layer
 *
 * Nothing here re-implements the book's arithmetic or its prompt plumbing.
 * The service imports the one shared implementation:
 *
 * - `../../../shared/prompts/builder.ts` — `buildPrompt`, `estimateTokens`,
 *   `promptHash`: the prompt is assembled and priced in one place, so Chapter
 *   10's playground and this service quote the same token count.
 * - `../../../shared/prompts/registry.ts` — `PromptRegistry`: the prompt's
 *   version history, so a ticket can be re-triaged with an older prompt and
 *   the difference measured.
 * - `../../../shared/metrics/metrics.ts` — `precision`, `recall`, `f1`,
 *   `confusionMatrix`, `accuracy`: the scoring, so the F1 in this project and
 *   the F1 in Chapter 10 are the same number for the same data.
 *
 * ## The prompt version is part of the request
 *
 * A triage request names the prompt version it wants. The service looks that
 * version up in the registry, builds the prompt from its parts, and records
 * the version's number and content hash with the answer. Re-triaging a ticket
 * with an older prompt is therefore a normal request, not a special case, and
 * the difference between two versions is measurable.
 */

import type { Message, Provider } from "../../../labs/07/solution/chatkit.ts";
import {
  accuracy,
  type ConfusionMatrix,
  confusionMatrix,
  f1,
  precision,
  recall,
} from "../../../shared/metrics/metrics.ts";
import {
  type BuiltPrompt,
  buildPrompt,
  estimateTokens,
  type PromptParts,
  promptHash,
} from "../../../shared/prompts/builder.ts";
import { PromptRegistry } from "../../../shared/prompts/registry.ts";
import {
  type GoldLabels,
  type LabelledTicket,
  ticketInput,
} from "./dataset.ts";

/** The prompt id this project registers its templates under. */
export const PROMPT_ID = "triage.kestrel";

/** The categories the pipeline may return. */
export const CATEGORIES = [
  "bug",
  "feature_request",
  "how_to",
  "billing",
  "security",
] as const;

/** The priorities the pipeline may return. */
export const PRIORITIES = ["P1", "P2", "P3"] as const;

/** The routes the pipeline may return. */
export const ROUTES = [
  "engineering",
  "product",
  "support",
  "finance",
  "security",
] as const;

/** One classification: four separate fields, never one blob of text. */
export type Triage = {
  /** What kind of ticket it is. */
  category: string;
  /** How urgent it is. */
  priority: string;
  /** Which team it goes to. */
  route: string;
  /** How sure the model was, from 0 to 1. */
  confidence: number;
};

/** One triage, with the prompt that produced it. */
export type TriageResult = {
  /** The classification, as four separate fields. */
  triage: Triage;
  /** The prompt version that produced it. */
  promptVersion: number;
  /** The content hash of that prompt version. */
  promptHash: string;
  /** The prompt that was sent. */
  prompt: BuiltPrompt;
};

/** A request the caller got wrong. */
export class TriageError extends Error {
  override name = "TriageError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The JSON schema the model is asked to answer with. */
export const TRIAGE_SCHEMA = {
  type: "object",
  required: ["category", "priority", "route", "confidence"],
  additionalProperties: false,
  properties: {
    category: { type: "string", enum: [...CATEGORIES] },
    priority: { type: "string", enum: [...PRIORITIES] },
    route: { type: "string", enum: [...ROUTES] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
  },
} as const;

/**
 * The first prompt version: the plain template.
 *
 * The parts are the shared builder's parts, so the prompt comes out in the
 * book's section order — ROLE, TASK, CONTEXT, EXAMPLES, CONSTRAINTS, OUTPUT
 * FORMAT — and the same parts always hash to the same version.
 */
export function v1Parts(): PromptParts {
  // #region v1
  return {
    role: "You are the triage assistant for the Kestrel ticketing system.",
    task: "Read the ticket and decide its category, its priority and the team it goes to.",
    context:
      "Kestrel is a synthetic product used only in this book. The teams are engineering, product, support, finance and security.",
    examples: [
      {
        input: "The export button crashes when the list is empty.",
        output:
          '{"category":"bug","priority":"P2","route":"engineering","confidence":0.9}',
      },
      {
        input: "How do I add a teammate to the workspace?",
        output:
          '{"category":"how_to","priority":"P3","route":"support","confidence":0.94}',
      },
    ],
    constraints: [
      "Answer with JSON only: no prose, no markdown.",
      "Use only the categories, priorities and routes listed above.",
      "Judge the impact on the workspace, never the reporter's channel or cohort.",
    ],
    outputFormat:
      '{"category": "bug|feature_request|how_to|billing|security", "priority": "P1|P2|P3", "route": "engineering|product|support|finance|security", "confidence": 0.0-1.0}',
  };
  // #endregion v1
}

/**
 * The second prompt version: the template with the security rule added.
 *
 * Registering it gives the registry a second version under the same id, and
 * the earlier one stays. That is what makes "re-triage this ticket with the
 * old prompt" a request rather than a rewrite.
 */
export function v2Parts(): PromptParts {
  // #region v2
  const parts = v1Parts();
  const constraints = [...(parts.constraints ?? [])];
  constraints.push(
    "A ticket about access, roles or audit history is always security, and its route is always security.",
  );
  return { ...parts, constraints };
  // #endregion v2
}

/** How to build the service. */
export type ServiceOptions = {
  /** The provider that answers the request. */
  provider: Provider;
  /** The price of a million input tokens, for the prompt's cost estimate. */
  pricePerMillionTokens?: number;
};

export class TriageService {
  private readonly provider: Provider;
  private readonly price: number;
  /** The prompt's version history. */
  readonly registry = new PromptRegistry();
  /** Every triage this service has performed, in order. */
  readonly log: TriageResult[] = [];

  constructor(options: ServiceOptions) {
    this.provider = options.provider;
    this.price = options.pricePerMillionTokens ?? 0;
    // Registering v1 then v2 gives two versions under one id. The registry
    // returns the same version when the same content is registered again, so
    // calling this twice does not create a third.
    this.registry.register(PROMPT_ID, v1Parts());
    this.registry.register(PROMPT_ID, v2Parts());
  }

  /** The prompt versions available, oldest first. */
  versions(): { version: number; hash: string }[] {
    return this.registry.list(PROMPT_ID).map((entry) => ({
      version: entry.version,
      hash: entry.hash,
    }));
  }

  /**
   * The prompt of one version, built and priced.
   *
   * Asking for a version that does not exist is a bad request (404), not a
   * silent fallback to the newest one: a silent fallback would make the
   * measurement wrong without saying so.
   */
  promptFor(version?: number): { parts: PromptParts; built: BuiltPrompt } {
    const entry =
      version === undefined
        ? this.registry.get(PROMPT_ID)
        : this.registry.get(PROMPT_ID, version);
    if (!entry) {
      throw new TriageError(
        404,
        version === undefined
          ? `no prompt is registered under ${PROMPT_ID}`
          : `prompt ${PROMPT_ID} has no version ${version}`,
      );
    }
    return {
      parts: entry.parts,
      built: buildPrompt(entry.parts, {
        pricePerMillionTokens: this.price,
      }),
    };
  }

  /**
   * The prompt body for one ticket: the template with the ticket's subject
   * and body in the context.
   *
   * **The gold labels never appear here.** The ticket arrives as
   * `{subject, body}` — {@link ticketInput} — and nothing else about it is
   * copied in.
   */
  promptPartsFor(
    ticket: { subject: string; body: string },
    version?: number,
  ): PromptParts {
    // #region prompt-parts
    const { parts } = this.promptFor(version);
    const input = ticketInput(ticket);
    const context = [
      parts.context ?? "",
      "",
      "TICKET",
      `Subject: ${input.subject}`,
      `Body: ${input.body}`,
    ]
      .filter((line) => line.length > 0)
      .join("\n");
    return { ...parts, context };
    // #endregion prompt-parts
  }

  /**
   * Triage one ticket.
   *
   * The answer comes back as four separate fields. A model that answers with
   * something else — prose, a partial object, an unknown category — is a bad
   * answer, and the service says so rather than passing it on.
   */
  async triage(
    ticket: { subject: string; body: string },
    version?: number,
  ): Promise<TriageResult> {
    if (
      typeof ticket?.subject !== "string" ||
      typeof ticket?.body !== "string" ||
      ticket.subject.trim().length === 0
    ) {
      throw new TriageError(400, "a ticket needs a subject and a body");
    }
    const entry =
      version === undefined
        ? this.registry.get(PROMPT_ID)
        : this.registry.get(PROMPT_ID, version);
    if (!entry) {
      throw new TriageError(
        404,
        version === undefined
          ? `no prompt is registered under ${PROMPT_ID}`
          : `prompt ${PROMPT_ID} has no version ${version}`,
      );
    }
    const parts = this.promptPartsFor(ticket, version);
    const built = buildPrompt(parts, { pricePerMillionTokens: this.price });
    // #region request
    const messages: Message[] = [
      { role: "system", content: built.text },
      { role: "user", content: `Subject: ${ticket.subject}` },
    ];
    const raw = await this.provider.chat(messages, {
      model: "recorded-triage",
      structuredOutput: { name: "triage", schema: TRIAGE_SCHEMA },
    });
    const triage = parseTriage(raw.text);
    const result: TriageResult = {
      triage,
      promptVersion: entry.version,
      promptHash: entry.hash,
      prompt: built,
    };
    this.log.push(result);
    return result;
    // #endregion request
  }

  /**
   * Score the service against a labelled split.
   *
   * The split's gold labels are read **here**, after the predictions are
   * made: they never reach a request. Every ticket is triaged with the given
   * prompt version, and the predictions are scored with the shared metrics.
   *
   * The report carries precision, recall and F1 **per category**, plus the
   * accuracy, the macro averages and the confusion matrix.
   */
  async evaluate(
    tickets: readonly LabelledTicket[],
    version?: number,
  ): Promise<TriageReport> {
    // #region evaluate
    const predictions: { predicted: string; actual: string }[] = [];
    const perTicket: {
      id: string;
      predicted: string;
      actual: string;
      correct: boolean;
      priorityCorrect: boolean;
      routeCorrect: boolean;
    }[] = [];
    for (const ticket of tickets) {
      const result = await this.triage(ticket, version);
      predictions.push({
        predicted: result.triage.category,
        actual: ticket.labels.category,
      });
      perTicket.push({
        id: ticket.id,
        predicted: result.triage.category,
        actual: ticket.labels.category,
        correct: result.triage.category === ticket.labels.category,
        priorityCorrect: result.triage.priority === ticket.labels.priority,
        routeCorrect: result.triage.route === ticket.labels.route,
      });
    }
    return buildReport(predictions, perTicket);
    // #endregion evaluate
  }
}

/** What `evaluate` reports. */
export type TriageReport = {
  /** How many tickets were scored. */
  size: number;
  /** The fraction of tickets whose category was right. */
  accuracy: number;
  /** One row per category, in the confusion matrix's class order. */
  perCategory: {
    category: string;
    support: number;
    precision: number;
    recall: number;
    f1: number;
  }[];
  /** The unweighted mean of the per-category F1 scores. */
  macroF1: number;
  /** The unweighted mean of the per-category precision scores. */
  macroPrecision: number;
  /** The unweighted mean of the per-category recall scores. */
  macroRecall: number;
  /** The confusion matrix itself, from the shared layer. */
  matrix: ConfusionMatrix;
  /** The fraction of tickets whose priority was right. */
  priorityAccuracy: number;
  /** The fraction of tickets whose route was right. */
  routeAccuracy: number;
  /** One row per ticket, so a reader can see which ones were wrong. */
  perTicket: {
    id: string;
    predicted: string;
    actual: string;
    correct: boolean;
    priorityCorrect: boolean;
    routeCorrect: boolean;
  }[];
};

/**
 * Build the report from the predictions.
 *
 * Every score here comes from the shared metrics module; this function only
 * arranges them. The per-category rows are the shared confusion matrix's own
 * rows, so the F1 of a category in this report is the F1 of that category in
 * the matrix.
 */
export function buildReport(
  predictions: readonly { predicted: string; actual: string }[],
  perTicket: TriageReport["perTicket"],
): TriageReport {
  const matrix = confusionMatrix(predictions);
  const perCategory = matrix.perClass.map((row) => ({
    category: row.class,
    support: row.support,
    precision: row.precision,
    recall: row.recall,
    f1: row.f1,
  }));
  const count = (flag: "correct" | "priorityCorrect" | "routeCorrect") =>
    perTicket.filter((row) => row[flag]).length;
  const size = perTicket.length;
  return {
    size,
    accuracy: accuracy(predictions),
    perCategory,
    macroF1: matrix.macroF1,
    macroPrecision: matrix.macroPrecision,
    macroRecall: matrix.macroRecall,
    matrix,
    priorityAccuracy: size === 0 ? 0 : count("priorityCorrect") / size,
    routeAccuracy: size === 0 ? 0 : count("routeCorrect") / size,
    perTicket: [...perTicket],
  };
}

/**
 * Parse the model's answer into four separate fields.
 *
 * A bad answer — prose, a partial object, a category outside the list — is
 * refused with a 502, because a classification nobody can trust is worse than
 * no classification.
 */
export function parseTriage(text: string): Triage {
  // #region parse
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new TriageError(502, "the model did not answer with JSON");
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TriageError(502, "the model's answer is not a JSON object");
  }
  const answer = raw as Record<string, unknown>;
  const category = answer.category;
  const priority = answer.priority;
  const route = answer.route;
  const confidence = answer.confidence;
  if (typeof category !== "string" || !CATEGORIES.includes(category as never)) {
    throw new TriageError(
      502,
      `the model's category ${JSON.stringify(category)} is not one of ${CATEGORIES.join(", ")}`,
    );
  }
  if (typeof priority !== "string" || !PRIORITIES.includes(priority as never)) {
    throw new TriageError(
      502,
      `the model's priority ${JSON.stringify(priority)} is not one of ${PRIORITIES.join(", ")}`,
    );
  }
  if (typeof route !== "string" || !ROUTES.includes(route as never)) {
    throw new TriageError(
      502,
      `the model's route ${JSON.stringify(route)} is not one of ${ROUTES.join(", ")}`,
    );
  }
  if (typeof confidence !== "number" || !Number.isFinite(confidence)) {
    throw new TriageError(502, "the model's confidence is not a number");
  }
  return { category, priority, route, confidence };
  // #endregion parse
}

/**
 * The score of one category against a set of predictions.
 *
 * A thin wrapper over the shared metrics, kept here so a reader sees the
 * shared module being used rather than reimplemented.
 */
export function scoreCategory(
  predictions: readonly { predicted: string; actual: string }[],
  category: string,
): { precision: number; recall: number; f1: number } {
  return {
    precision: precision(predictions, category),
    recall: recall(predictions, category),
    f1: f1(predictions, category),
  };
}

/** The tokens a prompt costs, from the shared builder. */
export function promptTokens(text: string): number {
  return estimateTokens(text);
}

/** The content hash of a prompt's parts, from the shared builder. */
export function hashParts(parts: PromptParts): string {
  return promptHash(parts);
}

export type { GoldLabels };
