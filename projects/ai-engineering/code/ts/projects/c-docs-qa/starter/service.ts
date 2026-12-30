/**
 * Project C starter: the docs Q&A service and the recommender. This file is
 * yours.
 *
 * A `DocsQaService` takes a **question** and a **user**, retrieves the
 * candidate chunks with the shared retrieval layer, applies the access filter
 * **before** the ranking is shown to the caller, reranks, builds the prompt
 * with the shared builder, calls the provider with the recorded responses, and
 * returns `{ answer, citations }`.
 *
 * The shared layer is given and must be **imported**, not copied:
 *
 * - `../../../shared/retrieval/index.ts` — `embed`, `buildCorpusIndex`,
 *   `searchIndex`, `rerank`, `applyAccessFilter`, `chunk`, `loadCorpus`;
 * - `../../../shared/metrics/metrics.ts` — `recallAtK`,
 *   `meanReciprocalRank`, `ndcg`;
 * - `../../../shared/prompts/builder.ts` — `buildPrompt`, `estimateTokens`,
 *   `promptHash`.
 *
 * `provider.ts` is given: the recorded provider, and `CONTEXT_MARKER`, which
 * separates the question from the retrieved documents in the user message.
 * `documents.ts` is yours: it reads the corpus.
 *
 * ## The order of operations, and why it is that order
 *
 * ```text
 * question ─► embed ─► searchIndex(filter = access rule) ─► rerank ─► prompt ─► provider
 *                                                 ▲
 *                                                 └── the denied documents were never scored
 * ```
 *
 * The filter is a **filter on the index**, not a filter on the output. A
 * document the user may not read is never scored, never ranked and never
 * reaches the prompt. Filtering afterwards — retrieving everything and hiding
 * what the user may not see — would put the document in the model's context,
 * which is exactly the leak the rule exists to prevent.
 *
 * ## The recommender is part of the project, not a separate script
 *
 * Given a document the user is reading, `recommend()` returns the related
 * articles by embedding similarity, filtered by the **same** access groups.
 * A reader who may not read a document must not see it suggested either: a
 * recommendation is a disclosure.
 *
 * ## The gold answer never reaches a model input
 *
 * The service sends the question and the retrieved chunks. It does not send
 * the question's `reference_answer`, its `relevant_doc_ids` or its split.
 *
 * ## The steps
 *
 *   1. `promptParts()`: the prompt template, with the instructions only: the
 *      retrieved documents go in the user message, after `CONTEXT_MARKER`
 *   2. `answer()`: embed, search **with the filter on**, rerank, build the
 *      prompt, call the provider, and return the answer with its citations
 *   3. `mayRead()`: the permission rule, applied to one document
 *   4. `recommend()`: the related articles, filtered by the same rule
 *   5. `measure()`: the retrieval metrics on the held-out split
 *
 * Check with `pnpm project C`.
 */

import type { Provider } from "../../../labs/07/solution/chatkit.ts";
import type {
  BuiltPrompt,
  PromptParts,
} from "../../../shared/prompts/builder.ts";
import type { AccessFilterOptions } from "../../../shared/retrieval/index.ts";
import type { KestrelDocument, KestrelUser } from "./documents.ts";

/** The prompt id this project registers its template under. */
export const PROMPT_ID = "docsqa.kestrel";

/** One citation: the document the answer came from, and the chunk in it. */
export type Citation = {
  /** The id of the document cited, such as `KES-DOC-001`. */
  documentId: string;
  /** The id of the chunk cited, such as `KES-DOC-001-0`. */
  chunkId: string;
  /** The document's title. */
  title: string;
  /** The text of the chunk, trimmed for display. */
  snippet: string;
  /** The retrieval score that put the chunk where it is. */
  score: number;
};

/** One answer: the text and the documents it came from. */
export type DocsQaAnswer = {
  /** The answer text. */
  answer: string;
  /** The citations, best first. */
  citations: Citation[];
  /** The prompt that produced the answer, with its version and hash. */
  prompt: BuiltPrompt;
};

/** One related article. */
export type RelatedArticle = {
  /** The id of the related document. */
  documentId: string;
  /** Its title. */
  title: string;
  /** The embedding similarity that put it where it is. */
  score: number;
};

/** A request the caller got wrong. */
export class DocsQaError extends Error {
  override name = "DocsQaError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The related-articles fixture: which documents are related to which.
 *
 * The service computes the related articles by embedding similarity, and the
 * acceptance test checks them against this table. The table is the measured
 * result, recorded: it is what the shared similarity produced for the
 * shipped corpus, so a reader can check the service's recommender against a
 * known answer rather than against its own output.
 */
export type RelatedFixture = {
  /** The document the reader is reading. */
  documentId: string;
  /** The related documents, best first. */
  relatedDocIds: string[];
  /**
   * A document that the reader may **not** see, and that the similarity
   * would otherwise have ranked. The recommender must not suggest it.
   */
  crossGroupDocumentId?: string;
};

/** How many candidates the retrieval keeps before the reranker runs. */
export const CANDIDATE_K = 8;
/** How many chunks the answer cites. */
export const CITATION_K = 3;
/** How many related articles the recommender returns by default. */
export const RELATED_K = 3;
/** The answer when nothing was retrieved for this reader. No model is asked. */
export const NO_ANSWER =
  "The documents available to you do not answer this question.";
/** The chunk size the shared chunker uses for a document. */
export const CHUNK_SIZE = 800;

/** How the service is built. */
export type ServiceOptions = {
  /** The provider that answers the request. */
  provider: Provider;
  /** The price of a million input tokens, for the prompt's cost estimate. */
  pricePerMillionTokens?: number;
};

export class DocsQaService {
  private readonly provider: Provider;
  /** The price of a million input tokens, for the prompt's cost estimate. */
  readonly price: number;
  /** Every answer this service has given, in order. */
  readonly log: DocsQaAnswer[] = [];

  constructor(options: ServiceOptions) {
    this.provider = options.provider;
    this.price = options.pricePerMillionTokens ?? 0;
  }

  /**
   * The permission rule, as a filter on the index.
   *
   * The rule is the Kestrel one: the caller must be in the document's tenant
   * **and** share at least one access group with it. There is no
   * administrator and no wildcard: a caller with no groups may read nothing.
   */
  accessRule(_user: KestrelUser): AccessFilterOptions {
    // TODO step 1: return the rule as the shared layer's filter options: the
    // user's tenant, and no required groups (the document's own groups apply).
    throw new Error("TODO step 1: build the access rule");
  }

  /**
   * May this user read this document?
   *
   * The same rule the retrieval uses, applied to one document, so the
   * acceptance test can check all 400 access-control cases against the
   * service itself rather than against a copy of the rule.
   */
  mayRead(user: KestrelUser, document: KestrelDocument): boolean {
    // TODO step 3: build a candidate for the document and pass it through the
    // shared applyAccessFilter with the user's groups and the user's tenant.
    throw new Error(
      `TODO step 3: decide whether ${user.id} may read ${document.id}`,
    );
  }

  /**
   * Answer a question for a user.
   *
   * The steps, in this order:
   *
   * 1. embed the question with the shared layer;
   * 2. search the shared corpus index **with the access filter on**, so a
   *    document the user may not read is never scored;
   * 3. rerank the survivors with the trained `shared/reranker` model;
   * 4. build the prompt with the shared builder;
   * 5. call the provider and return the answer with its citations. When
   *    nothing was retrieved for this reader, do not call it: the answer is
   *    `NO_ANSWER`.
   */
  async answer(question: string, _user: KestrelUser): Promise<DocsQaAnswer> {
    // TODO step 2: embed the question, search the corpus index with the
    // access filter on, rerank, chunk each cited document with the shared
    // chunker, build the prompt, and call the provider with two messages: the
    // prompt as the system message, and the question, CONTEXT_MARKER and the
    // retrieved chunks as the user message. Return the answer with its
    // citations.
    throw new Error(`TODO step 2: answer ${JSON.stringify(question)}`);
  }

  /**
   * The related articles for a document the user is reading.
   *
   * The related articles are the documents nearest the read one by embedding
   * similarity — the shared similarity, over the shared corpus. They are
   * then filtered by the **same** access rule the answer path uses, and the
   * filter runs before the list is shown: a document the user may not read is
   * not suggested. A recommendation is a disclosure.
   */
  async recommend(
    documentId: string,
    _user: KestrelUser,
    _k: number = RELATED_K,
  ): Promise<RelatedArticle[]> {
    // TODO step 4: search the corpus index for the read document's own
    // corpus text, with the same access filter on and the read document
    // itself excluded, and return the first k survivors. A document that the
    // user may not read gets the 404 of an unknown one.
    throw new Error(`TODO step 4: recommend articles for ${documentId}`);
  }

  /**
   * The related-articles fixture: the recorded, measured result.
   * This method is given.
   *
   * The recommender's output is a measurement of the shared similarity over
   * the shipped corpus, so the acceptance test checks it against a recorded
   * table rather than against the service's own output. The table is the
   * result the shared layer produced, frozen.
   */
  relatedFixture(): RelatedFixture[] {
    return RELATED_FIXTURE.map((entry) => ({ ...entry }));
  }
}

/**
 * The prompt template: the instructions the service controls, and nothing else.
 *
 * It has no context part. The retrieved documents are untrusted data, so they
 * travel in the user message, after `CONTEXT_MARKER`. It has no examples part
 * either: the natural example is a Kestrel question with its reference answer.
 */
export function promptParts(): PromptParts {
  // TODO step 1: return the template's role, task, constraints and output
  // format, with no context part and no examples part.
  throw new Error("TODO step 1: write the prompt template");
}

/**
 * The recorded related articles. Given: the acceptance test reads them, so
 * leave them as they are.
 *
 * Two entries, both measured with the shared similarity over the shipped
 * corpus and both frozen here so the acceptance test compares the service
 * with a known answer.
 *
 * - `KES-DOC-001` (Platform service map) is related to the documents about
 *   structured logs, the Atlas release and the retrieval authorization: the
 *   platform's own machinery.
 * - `KES-DOC-008` (Platform retrieval authorization) is related to the
 *   documents about the Atlas release, the platform service map and the
 *   ingestion checklist.
 *
 * The `crossGroupDocumentId` names a document the similarity ranks but the
 * reader may not see: `KES-DOC-035` and `KES-DOC-034` are Commerce documents
 * in the `security` group, and the platform reader holds neither the Commerce
 * tenant nor the security group. The recommender must not suggest them.
 */
export const RELATED_FIXTURE: RelatedFixture[] = [
  {
    documentId: "KES-DOC-001",
    relatedDocIds: ["KES-DOC-013", "KES-DOC-003", "KES-DOC-008"],
    crossGroupDocumentId: "KES-DOC-035",
  },
  {
    documentId: "KES-DOC-008",
    relatedDocIds: ["KES-DOC-003", "KES-DOC-001", "KES-DOC-010"],
    crossGroupDocumentId: "KES-DOC-034",
  },
];
