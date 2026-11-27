/**
 * Project B starter: the triage service. This file is yours.
 *
 * A `TriageService` takes a ticket, builds a prompt from a **versioned**
 * template, calls the provider with structured output, and returns the
 * classification as four **separate** fields: `category`, `priority`, `route`
 * and `confidence`.
 *
 * The shared layer is given and must be **imported**, not copied:
 *
 * - `../../../shared/prompts/builder.ts` — `buildPrompt`, `estimateTokens`,
 *   `promptHash`;
 * - `../../../shared/prompts/registry.ts` — `PromptRegistry`;
 * - `../../../shared/metrics/metrics.ts` — `precision`, `recall`, `f1`,
 *   `confusionMatrix`, `accuracy`.
 *
 * `dataset.ts` and `provider.ts` are given: the labelled tickets and the
 * recorded provider.
 *
 * The steps:
 *   1. `TriageService`: register the two prompt versions in the registry
 *   2. `triage()`: build the prompt, call the provider, parse the answer into
 *      four separate fields
 *   3. `parseTriage()`: refuse a bad answer
 *   4. `evaluate()`: score the service against the labelled split with the
 *      shared metrics
 *   5. `promptPartsFor()`: put the ticket in the prompt — and only the subject
 *      and the body, never the gold labels
 *
 * Check with `pnpm project B`.
 */

import type { Provider } from "../../../labs/07/solution/chatkit.ts";
import type {
  ConfusionMatrix,
  PredictionPair,
} from "../../../shared/metrics/metrics.ts";
import { accuracy, confusionMatrix } from "../../../shared/metrics/metrics.ts";
import type {
  BuiltPrompt,
  PromptParts,
} from "../../../shared/prompts/builder.ts";
import { buildPrompt } from "../../../shared/prompts/builder.ts";
import { PromptRegistry } from "../../../shared/prompts/registry.ts";
import type { LabelledTicket } from "./dataset.ts";
import { ticketInput } from "./dataset.ts";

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
}

/**
 * The second prompt version: the template with the security rule added.
 *
 * Registering it gives the registry a second version under the same id, and
 * the earlier one stays. That is what makes "re-triage this ticket with the
 * old prompt" a request rather than a rewrite.
 */
export function v2Parts(): PromptParts {
  const parts = v1Parts();
  const constraints = [...(parts.constraints ?? [])];
  constraints.push(
    "A ticket about access, roles or audit history is always security, and its route is always security.",
  );
  return { ...parts, constraints };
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
    // TODO step 1: register v1Parts() and v2Parts() under PROMPT_ID, so the
    // registry holds two versions of the same prompt.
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
    // TODO step 1: look the version up in the registry and build it with the
    // shared buildPrompt, with pricePerMillionTokens this.price. An unknown
    // version is a TriageError(404, ...).
    throw new Error(
      `TODO step 1: look the prompt version ${version ?? "latest"} up in the registry and build it at ${this.price} per million tokens`,
    );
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
    // TODO step 5: take the version's parts and put the ticket's subject and
    // body in the context, using ticketInput(ticket) and nothing else.
    throw new Error(
      `TODO step 5: put the subject ${JSON.stringify(ticket.subject)} of version ${version ?? "latest"} in the prompt context`,
    );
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
    // TODO step 2: check the ticket, build the prompt, call the provider with
    // structuredOutput, parse the answer with parseTriage, and record the
    // result with its prompt version and hash.
    throw new Error(
      `TODO step 2: triage ${JSON.stringify(ticket.subject)} with version ${version ?? "latest"}`,
    );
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
    // TODO step 4: triage every ticket, build the prediction pairs, and score
    // them with the shared confusionMatrix and accuracy.
    throw new Error(
      `TODO step 4: score ${tickets.length} tickets against the labelled split with version ${version ?? "latest"}`,
    );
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
  predictions: readonly PredictionPair[],
  perTicket: TriageReport["perTicket"],
): TriageReport {
  // TODO step 4: read the scores off the shared confusionMatrix and accuracy.
  throw new Error(
    `TODO step 4: read the scores of ${predictions.length} predictions and ${perTicket.length} tickets off the shared confusion matrix`,
  );
}

/**
 * Parse the model's answer into four separate fields.
 *
 * A bad answer — prose, a partial object, a category outside the list — is
 * refused with a 502, because a classification nobody can trust is worse than
 * no classification.
 */
export function parseTriage(text: string): Triage {
  // TODO step 3: parse the JSON, check the four fields, and refuse a bad
  // answer with a TriageError(502, ...).
  throw new Error(
    `TODO step 3: parse the model's answer ${JSON.stringify(text)} into four fields`,
  );
}

/**
 * The score of one category against a set of predictions.
 *
 * A thin wrapper over the shared metrics, kept here so a reader sees the
 * shared module being used rather than reimplemented.
 */
export function scoreCategory(
  predictions: readonly PredictionPair[],
  category: string,
): { precision: number; recall: number; f1: number } {
  // TODO step 4: use the shared precision, recall and f1.
  throw new Error(
    `TODO step 4: score the category ${category} over ${predictions.length} predictions with the shared metrics`,
  );
}

// Keep the imports the steps need visible to the reader and to the linter.
export const SHARED_METRICS = { accuracy, confusionMatrix };
export const SHARED_PROMPTS = { buildPrompt, ticketInput };
