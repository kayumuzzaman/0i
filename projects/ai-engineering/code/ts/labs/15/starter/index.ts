/**
 * Lab 15 · advanced RAG and document ingestion.
 *
 * This is the **catch-up starter**: the plain retrieval pipeline of
 * Chapter 14, shipped so a reader can start Chapter 15 without having
 * finished Chapter 14. It embeds a question, searches the index and returns
 * the top *k* documents. That is the "before" of this chapter.
 *
 * YOUR TASK: add the four steps Chapter 15 teaches.
 *
 * 1. **Parsing.** `parseDocument` splits a document into chunks and gives
 *    each chunk a one-line summary of the document it came from, before the
 *    chunk is embedded. That is contextual retrieval.
 * 2. **Query rewriting.** `rewriteQuery` turns one question into several
 *    search queries: the original, a recorded multi-query paraphrase, and a
 *    recorded instruction-following HyDE response (prompt: the question only).
 * 3. **Reranking.** `rerankCandidates` re-orders the retrieved candidates
 *    with the trained `shared/reranker` model: a feature-based learning-to-rank
 *    model, not a transformer cross-encoder.
 * 4. **Permission-aware retrieval.** `retrieveForUser` must never return a
 *    document the user may not read. Not "return it and hide it": never
 *    return it.
 *
 * The signatures and the error types are fixed by the docstrings below and by
 * the checkpoint tests; the starter raises `NotImplementedError` for the four
 * steps above.
 *
 * The retrieval and the reranking are **not** yours to write. They are the
 * shared layers: `embed`, `retrieve`, `applyAccessFilter` and `rerank` from
 * `code/ts/shared/retrieval/index.ts`, and the trained `rerank` from
 * `code/ts/shared/reranker/index.ts`. Their Python twins live under
 * `code/py/shared/` and the two agree name for name and value for value.
 *
 * The lab runs **offline**: there is no network call, no API key and no
 * model download anywhere in it.
 */

/**
 * The shared measurement layer: recall@k, MRR and nDCG.
 *
 * These live in the **existing** metrics module, not in a second one, so a
 * reader looking for "how do I measure this" finds every measurement in the
 * same file.
 */
export {
  meanReciprocalRank,
  ndcg,
  type RankedQuery,
  recallAtK,
  retrievalMetrics,
} from "../../../shared/metrics/index.ts";
/** The trained learning-to-rank model: scores from pinned weights, not a lookup. */
export {
  extractFeatures,
  heldOutMetrics,
  loadModel,
  rerank as learnedRerank,
  rerankScored,
  score as learnedScore,
} from "../../../shared/reranker/index.ts";
/** The shared retrieval layer: the one place the book turns text into a ranking. */
export {
  type AccessFilterOptions,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  type Chunk,
  type ChunkOptions,
  type Corpus,
  type CorpusDocument,
  type CorpusQuestion,
  chunk,
  cosineSimilarity,
  DIMENSIONS,
  embed,
  embedBatch,
  hashVector,
  loadCorpus,
  type RerankedId,
  type RerankOptions,
  type RetrieveOptions,
  rerank,
  retrieve,
  type ScoredId,
  searchIndex,
  tokenize,
  type VectorIndex,
} from "../../../shared/retrieval/index.ts";
/** The lab's fixtures: the corpus, the pinned scores, the users and the access cases. */
export {
  type AccessCase,
  CHECKED,
  corpus,
  documents,
  type LabUser,
  loadAccessCases,
  loadManagedFileSearchRecording,
  loadRecordedScores,
  loadUsers,
  type ManagedFileSearchRecording,
  PROVENANCE,
  questions,
  type RecordedScores,
  type RecordedScoreTable,
  recordedScoresFor,
  recordedScoresForId,
} from "../lab.ts";

import type { CorpusDocument } from "../../../shared/retrieval/index.ts";
import { loadCorpus } from "../../../shared/retrieval/index.ts";
import type { AccessCase, LabUser } from "../lab.ts";
import { loadAccessCases, loadRecordedScores, loadUsers } from "../lab.ts";

/** One parsed document: the summary its chunks carry, and the chunks. */
export type ParsedDocument = {
  /** The document id, such as `KES-DOC-001`. */
  id: string;
  /** The document's title. */
  title: string;
  /** The tenant that owns the document. */
  tenantId: string;
  /** The access groups that may read the document. */
  accessGroups: string[];
  /**
   * The one-line summary of the whole document, prepended to every chunk
   * before it is embedded.
   */
  summary: string;
  /** The document's chunks, each carrying the summary. */
  chunks: { id: string; text: string }[];
};

/** How `parseDocument` should split a document. */
export type ParseOptions = {
  /** The chunk size in characters. The default is 320. */
  chunkSize?: number;
  /** How many characters two neighbouring chunks share. The default is 40. */
  overlap?: number;
  /**
   * Whether to prepend the document's summary to each chunk.
   *
   * The default is `true`: that is the point of the exercise. Set it to
   * `false` to measure the plain chunks, which is what Exercise 15.3 does.
   */
  contextual?: boolean;
};

/** How `rewriteQuery` should rewrite. */
export type RewriteOptions = {
  /**
   * How many queries to produce. The default is 3: the original, the
   * multi-query paraphrase and the HyDE hypothetical answer.
   */
  limit?: number;
  /**
   * Which rewrites to produce.
   *
   * - `"multi"`: the original question and a paraphrase of it.
   * - `"hyde"`: the original question and a hypothetical answer to it.
   * - `"both"`: the original, the paraphrase and the hypothetical answer.
   *
   * The default is `"both"`.
   */
  mode?: "multi" | "hyde" | "both";
};

/** How `retrieveForUser` should retrieve. */
export type RetrieveForUserOptions = {
  /** How many candidates to retrieve before the filter runs. The default is 20. */
  candidateCount?: number;
  /** How many results to return. The default is 5. */
  topK?: number;
};

/** One index, in the shape `migrateIndex` moves between. */
export type MigrationIndex = {
  /** The name of the index, such as `"kestrel-v1"`. */
  name: string;
  /** The documents in the index. */
  entries: {
    id: string;
    vector: number[];
    tenantId: string;
    accessGroups: string[];
  }[];
};

/** How `migrateIndex` should migrate. */
export type MigrationOptions = {
  /**
   * How many documents to move per backfill batch. The default is 10.
   *
   * A migration that moves every document at once has no cutover to speak
   * of: the target index is either empty or complete. Moving in batches is
   * what makes the two indexes "side by side".
   */
  batchSize?: number;
  /**
   * The clock, returning a millisecond timestamp. The default is
   * `Date.now`. The tests pass a fixed clock so the report is repeatable.
   */
  now?: () => number;
};

/** What a migration did. */
export type MigrationReport = {
  /** The name of the source index. */
  source: string;
  /** The name of the target index. */
  target: string;
  /** How many documents were in the source. */
  total: number;
  /** How many documents were moved into the target. */
  moved: number;
  /** How many backfill batches the move took. */
  batches: number;
  /** How long the move took, in milliseconds. */
  durationMs: number;
  /** True when every source document is now in the target. */
  cutover: boolean;
};

/** What an evaluation of the pipeline found. */
export type EvaluationReport = {
  /** The split the evaluation ran on. */
  split: "train" | "validation" | "test";
  /** How many questions were evaluated. */
  questions: number;
  /** The metrics of the plain vector search. */
  before: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
  /** The metrics of the reranked search. */
  after: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
  /** The `k` the recall was measured at. */
  k: number;
};

/**
 * Split a document into chunks, each carrying the document's summary.
 *
 * - The document's summary is its title and its first sentence, joined with
 *   a colon: `"Platform service map: Relay delivers webhooks; ..."`.
 * - Each chunk's text is the summary, a newline, and the chunk's own text,
 *   when `contextual` is on (the default). When it is off, the chunk's text
 *   is the chunk alone.
 * - The chunks are cut with the shared `chunk`, so the two languages cut the
 *   same way.
 *
 * The chunk ids are `<documentId>-<index>`, counting from 0.
 */
/**
 * The one-line summary of a document: its title and its first sentence.
 *
 * The corpus's documents are a title line and one contract sentence, so the
 * summary is the title, a colon, and that sentence. It is deliberately short:
 * it is prepended to **every** chunk, so a long summary would be paid for
 * once per chunk.
 *
 * The summary is what `parseDocument` prepends to each chunk before the chunk
 * is embedded. That is contextual retrieval.
 */
export function summarize(_document: { title: string; text: string }): string {
  throw new Error("Implement summarize");
}

export function parseDocument(
  _document: { id: string; title: string; text: string },
  _options: ParseOptions = {},
): ParsedDocument {
  throw new Error("Implement parseDocument");
}

/**
 * Rewrite one question into the queries the pipeline actually searches with.
 *
 * The rewrites are **recorded from the question alone**, so the step runs
 * offline: the lab ships a table of rewrites for the corpus's questions, and
 * a question that is not in the table is returned unchanged. Each HyDE entry
 * holds the exact instruction-following prompt (question only) and its
 * recorded response; no gold answer or relevant ids reach either.
 *
 * - `"multi"`: the question, and a paraphrase of it.
 * - `"hyde"`: the question, and the recorded hypothetical document.
 * - `"both"`: the question, the paraphrase and the hypothetical document.
 *
 * The original question is always first. The rewrites come back in a stable
 * order, and the list never holds the same string twice.
 */
export function rewriteQuery(
  _query: string,
  _options: RewriteOptions = {},
): string[] {
  throw new Error("Implement rewriteQuery");
}

/**
 * Re-order the retrieved candidates with the trained learning-to-rank model.
 *
 * Call `shared/reranker`'s `rerank(query, candidates)` for the scores: it
 * returns one number per candidate, in the same order. A logistic-regression
 * model trained offline from the Kestrel labels produces them from six text
 * features; its weights are pinned in `shared/reranker/model.json`. This is
 * not a transformer cross-encoder, and nothing is downloaded or run live.
 *
 * - The candidates come back ordered by the model's score, highest first.
 * - Every candidate is scored, even one outside the shipped corpus.
 * - `options.topK` keeps the first *k* results. The default is 5.
 */
export function rerankCandidates(
  _query: string,
  _candidates: {
    id: string;
    score: number;
    tenantId?: string;
    accessGroups?: string[];
  }[],
  _options: { topK?: number } = {},
): {
  id: string;
  score: number;
  rerankScore: number;
  originalRank: number;
  tenantId?: string;
  accessGroups?: string[];
}[] {
  throw new Error("Implement rerankCandidates");
}

/**
 * Retrieve for one user, and never return a document they may not read.
 *
 * The order of the steps is the whole point:
 *
 * 1. Retrieve candidates from the index.
 * 2. Apply the shared access filter, **before** the ranking is built.
 * 3. Return the survivors.
 *
 * The filter runs inside the retrieval, so a document the user may not read
 * is never scored, never ranked and never returned. A pipeline that retrieved
 * it and then hid it would still have put it in the process's memory, and
 * still have logged its id.
 *
 * The Kestrel rule is **deny by default**: a document is allowed when the
 * user is in the document's tenant **and** shares at least one access group
 * with it. There is no wildcard group and no global administrator.
 */
export function retrieveForUser(
  _query: string,
  _user: { id: string; tenantId: string; accessGroups: string[] },
  _options: RetrieveForUserOptions = {},
): { id: string; score: number; tenantId?: string; accessGroups?: string[] }[] {
  throw new Error("Implement retrieveForUser");
}

/**
 * Move every document of one index into another.
 *
 * Two indexes live side by side while the migration runs: the source keeps
 * serving reads, and the target fills up in backfill batches.
 *
 * - The documents are moved in batches of `options.batchSize`, 10 by
 *   default.
 * - `report.moved` is how many documents reached the target.
 * - `report.batches` is how many batches it took.
 * - `report.durationMs` is how long it took, measured with `options.now`.
 * - `report.cutover` is true when every source document is in the target.
 *
 * The source index is not modified: the target is a copy, and the cutover
 * is the moment the caller switches reads over to it.
 */
export function migrateIndex(
  _source: MigrationIndex,
  _target: MigrationIndex,
  _options: MigrationOptions = {},
): MigrationReport {
  throw new Error("Implement migrateIndex");
}

/**
 * Measure the pipeline on the labelled questions of one split.
 *
 * - The "before" numbers are the plain vector search: `embed` the question,
 *   search the index, take the top *k*.
 * - The "after" numbers are the same search with the reranker applied.
 * - The metrics are the shared ones: recall@k, MRR and nDCG.
 * - The split defaults to `"test"`, which is held out: nothing in the lab is
 *   fitted on it.
 */
export function evaluate(
  _options: { split?: "train" | "validation" | "test"; k?: number } = {},
): EvaluationReport {
  throw new Error("Implement evaluate");
}

/** What comparing this lab's pipeline with the recorded managed file search found. */
export type ManagedComparisonReport = {
  /** This lab's own "after" metrics (parsed, rewritten, reranked). */
  ours: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
  /** The recorded, illustrative managed-file-search metrics. */
  managed: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
  /** `"ours"` when this lab's nDCG is higher, `"managed"` otherwise. */
  betterOn: "ours" | "managed";
};

/**
 * Compare this lab's own pipeline with the recorded managed-file-search
 * numbers, on the same held-out split and the same `k`.
 *
 * **The managed side is a synthetic recording, not a live benchmark** — see
 * `loadManagedFileSearchRecording`'s docstring. The comparison is a
 * discussion starter: it is only a fair comparison in the first place
 * because both sides are measured against the same held-out questions.
 */
export function compareWithManagedFileSearch(): ManagedComparisonReport {
  throw new Error("Implement compareWithManagedFileSearch");
}

/* -------------------------------------------------------------------------
 * The helpers the lab's own checks use. These are **given**: they read the
 * shipped fixtures and apply the Kestrel rule, so a starter that is missing
 * them would fail for the wrong reason. The reader's work is the five steps
 * above.
 * ---------------------------------------------------------------------- */

/**
 * Whether a user may read a document, by the Kestrel rule.
 *
 * The rule is **deny by default**: the user must be in the document's tenant
 * **and** share at least one access group with it. The helper exists so the
 * lab's tests can check the rule itself, and so the 400 shipped access cases
 * can be checked against it.
 */
export function mayRead(
  user: { tenantId: string; accessGroups: string[] },
  document: { tenantId: string; accessGroups: string[] },
): boolean {
  if (user.tenantId !== document.tenantId) return false;
  if (document.accessGroups.length === 0) return false;
  return document.accessGroups.some((group) =>
    user.accessGroups.includes(group),
  );
}

/** The corpus's users, read from the shipped fixture. */
export function users(): LabUser[] {
  return loadUsers();
}

/** The 400 shipped access cases. */
export function accessCases(): AccessCase[] {
  return loadAccessCases();
}

/** The trained model's pinned scores, read from the shipped fixture. */
export function recordedScores(): ReturnType<typeof loadRecordedScores> {
  return loadRecordedScores();
}

/** The corpus's documents, in id order. */
export function corpusDocuments(): CorpusDocument[] {
  return loadCorpus().documents;
}
