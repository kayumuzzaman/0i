/**
 * Lab 15 · advanced RAG and document ingestion — the solution.
 *
 * The starter is the plain retrieval pipeline of Chapter 14. This file adds
 * the four steps Chapter 15 teaches:
 *
 * 1. **Parsing** — `parseDocument` splits a document into chunks and gives
 *    each chunk a one-line summary of the document it came from, before the
 *    chunk is embedded. That is contextual retrieval.
 * 2. **Query rewriting** — `rewriteQuery` turns one question into several
 *    search queries: the original, a recorded multi-query paraphrase, and a
 *    recorded instruction-following HyDE response. Both rewrites come from a
 *    fixture whose prompt holds the question only; no gold answer reaches it.
 * 3. **Reranking** — `rerankCandidates` re-orders the retrieved candidates
 *    with the shared `shared/reranker` model: a feature-based learning-to-rank
 *    model trained offline from the Kestrel labels. No transformer
 *    cross-encoder is downloaded or run.
 * 4. **Permission-aware retrieval** — `retrieveForUser` never returns a
 *    document the user may not read.
 *
 * Plus the two operations the chapter needs on top of the pipeline:
 * `migrateIndex` moves an index into a new one in batches, and `evaluate`
 * measures the before-and-after on the labelled questions.
 *
 * Every number here comes from shipped data or the trained model's pinned
 * weights, and the lab runs **offline**: no network call, no API key and no
 * model download anywhere in it.
 */
import { readFileSync } from "node:fs";
import { type LiveProvider, liveProvider } from "../../../shared/live/index.ts";
import {
  type RankedQuery,
  retrievalMetrics,
} from "../../../shared/metrics/index.ts";
import { rerank as learnedRerank } from "../../../shared/reranker/index.ts";
import {
  applyAccessFilter,
  buildCorpusIndex,
  type Chunk,
  type CorpusDocument,
  type CorpusQuestion,
  chunk as chunkText,
  embed,
  loadCorpus,
  type RerankedId,
  rerank as rerankWith,
  retrieve,
  type VectorIndex,
} from "../../../shared/retrieval/index.ts";
import {
  type AccessCase,
  type LabUser,
  loadAccessCases,
  loadManagedFileSearchRecording,
  loadRecordedScores,
  loadUsers,
} from "../lab.ts";

/** The lab's fixtures, re-exported so a caller can reach the recordings. */
export {
  loadManagedFileSearchRecording,
  type ManagedFileSearchRecording,
} from "../lab.ts";

/* -------------------------------------------------------------------------
 * The recorded rewrites.
 * ---------------------------------------------------------------------- */

/** One question's recorded rewrites. */
export type RecordedRewrites = {
  /** The question itself. */
  question: string;
  /** The split the question belongs to. */
  split: string;
  /** The recorded multi-query paraphrase: the question asked a second way. */
  multiQuery: string;
  /**
   * The recorded instruction-following HyDE response: a hypothetical document
   * produced from the question alone. The exact prompt and its recorded output
   * ship in the fixture; the gold answer never reaches either.
   */
  hyde: string;
};

const REWRITES_FILE = new URL("../rewrites.json", import.meta.url);

let cachedRewrites: Record<string, RecordedRewrites> | undefined;

/**
 * The recorded rewrites, read once and cached.
 *
 * The file is `code/ts/labs/15/rewrites.json`: the recorded multi-query
 * paraphrases and the instruction-following HyDE responses for the corpus's
 * 100 labelled questions, with the exact prompt used for each. They are
 * **recorded, not generated live**, so the lab runs offline and gives the
 * same answer on every run. Every prompt holds the question and nothing
 * else: no `reference_answer`, relevant ids or split reaches a rewrite.
 *
 * The Python track reads the same file, so the two languages cannot disagree
 * about a rewrite.
 */
function loadRewrites(): Record<string, RecordedRewrites> {
  if (cachedRewrites !== undefined) return cachedRewrites;
  const payload = JSON.parse(readFileSync(REWRITES_FILE, "utf8")) as {
    questions: Record<string, RecordedRewrites>;
  };
  cachedRewrites = payload.questions;
  return cachedRewrites;
}

/**
 * The instructions a live model gets for the two rewrites (`LIVE=1` only). The
 * HyDE instruction is the one the recordings were made with.
 */
export const LIVE_MULTI_QUERY_INSTRUCTION =
  "Rewrite this question as one search query that asks the same thing in other words. Answer with the query only.";

/** The two rewrites, asked of a live model from the question alone. */
function liveRewrites(query: string, live: LiveProvider): RecordedRewrites {
  const { _hydeInstruction: instruction } = JSON.parse(
    readFileSync(REWRITES_FILE, "utf8"),
  ) as { _hydeInstruction: string };
  const ask = (system: string) =>
    live
      .chatSync([
        { role: "system", content: system },
        { role: "user", content: query },
      ])
      .text.trim();
  return {
    ...(rewritesFor(query) ?? ({ question: query } as RecordedRewrites)),
    multiQuery: ask(LIVE_MULTI_QUERY_INSTRUCTION),
    hyde: ask(instruction),
  };
}

/**
 * The recorded rewrites for one question.
 *
 * The lookup is by the question's **text**, because the lab's caller has
 * text and not ids. A question that is not in the table has no rewrites,
 * and the pipeline then searches with the question alone.
 */
function rewritesFor(query: string): RecordedRewrites | undefined {
  for (const entry of Object.values(loadRewrites())) {
    if (entry.question === query) return entry;
  }
  return undefined;
}

/* -------------------------------------------------------------------------
 * The corpus index, built once.
 * ---------------------------------------------------------------------- */

let cachedIndex: VectorIndex | undefined;

/** The corpus index: every document, with its vector, tenant and groups. */
function corpusIndex(): VectorIndex {
  if (cachedIndex !== undefined) return cachedIndex;
  cachedIndex = buildCorpusIndex();
  return cachedIndex;
}

/* -------------------------------------------------------------------------
 * 1. Parsing.
 * ---------------------------------------------------------------------- */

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

/**
 * The one-line summary of a document: its title and its first sentence.
 *
 * The corpus's documents are a title line and one contract sentence, so the
 * summary is the title, a colon, and that sentence. It is deliberately short:
 * it is prepended to **every** chunk, so a long summary would be paid for
 * once per chunk.
 */
export function summarize(document: { title: string; text: string }): string {
  const body = document.text.trim();
  // The title may already be the first line of the text; when it is, the
  // summary starts at the second line.
  const withoutTitle = body.startsWith(`${document.title}\n`)
    ? body.slice(document.title.length + 1).trim()
    : body;
  const firstSentence = splitFirstSentence(withoutTitle);
  return `${document.title}: ${firstSentence}`;
}

/** The text up to the first sentence boundary, with the boundary included. */
function splitFirstSentence(text: string): string {
  const match = /[.!?](?:\s|$)/.exec(text);
  if (match === null) return text.trim();
  return text.slice(0, match.index + 1).trim();
}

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
export function parseDocument(
  document: {
    id: string;
    title: string;
    text: string;
    tenantId?: string;
    accessGroups?: string[];
  },
  options: ParseOptions = {},
): ParsedDocument {
  const chunkSize = options.chunkSize ?? 320;
  const overlap = options.overlap ?? 40;
  const contextual = options.contextual ?? true;
  const summary = summarize(document);
  const pieces: Chunk[] = chunkText(document.text, {
    chunkSize,
    overlap,
    documentId: document.id,
  });
  const chunks = pieces.map((piece) => ({
    id: piece.id,
    text: contextual ? `${summary}\n${piece.text}` : piece.text,
  }));
  return {
    id: document.id,
    title: document.title,
    tenantId: document.tenantId ?? "",
    accessGroups: document.accessGroups ?? [],
    summary,
    chunks,
  };
}

/* -------------------------------------------------------------------------
 * 2. Query rewriting.
 * ---------------------------------------------------------------------- */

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

/**
 * Rewrite one question into the queries the pipeline actually searches with.
 *
 * The rewrites are **recorded from the question alone**, so the step runs
 * offline: the lab ships a table of rewrites for the corpus's questions, and
 * a question that is not in the table is returned unchanged. Each HyDE entry
 * records an instruction-following prompt (question only) and the response it
 * produced; no gold answer and no relevant ids contributed to either rewrite.
 *
 * - `"multi"`: the question, and a framed paraphrase of it.
 * - `"hyde"`: the question, and the recorded hypothetical document.
 * - `"both"`: the question, the paraphrase and the hypothetical document.
 *
 * The original question is always first. The rewrites come back in a stable
 * order, and the list never holds the same string twice.
 */
export function rewriteQuery(
  query: string,
  options: RewriteOptions = {},
): string[] {
  if (typeof query !== "string") {
    throw new TypeError("rewriteQuery takes a string");
  }
  const limit = options.limit ?? 3;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 1) {
    throw new RangeError("limit must be a number of at least 1");
  }
  const mode = options.mode ?? "both";
  if (mode !== "multi" && mode !== "hyde" && mode !== "both") {
    throw new RangeError("mode must be 'multi', 'hyde' or 'both'");
  }
  const live = liveProvider();
  // LIVE=1: a local model writes both rewrites from the question alone.
  const recorded = live ? liveRewrites(query, live) : rewritesFor(query);
  const out: string[] = [query];
  if (recorded !== undefined) {
    if (mode === "multi" || mode === "both") {
      out.push(recorded.multiQuery);
    }
    if (mode === "hyde" || mode === "both") {
      out.push(recorded.hyde);
    }
  }
  // The list never holds the same string twice, and the original question is
  // always first.
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of out) {
    if (seen.has(item)) continue;
    seen.add(item);
    unique.push(item);
  }
  return unique.slice(0, limit);
}

/* -------------------------------------------------------------------------
 * 3. Reranking.
 * ---------------------------------------------------------------------- */

/**
 * Re-order the retrieved candidates with the trained learning-to-rank model.
 *
 * The scores are the output of a small logistic-regression model fitted
 * offline from the Kestrel labels over six lexical and semantic features. It
 * lives in `shared/reranker`, with its weights pinned in `model.json`; no
 * transformer cross-encoder is downloaded or run. Both language tracks load
 * the same artifact, so this step is deterministic and offline.
 *
 * - The candidates come back ordered by the model's score, highest first.
 * - Every candidate is scored, including one the corpus does not hold (it
 *   then uses only its first-stage retrieval score and document length).
 * - `options.topK` keeps the first *k* results. The default is 5.
 */
export function rerankCandidates(
  query: string,
  candidates: {
    id: string;
    score: number;
    tenantId?: string;
    accessGroups?: string[];
  }[],
  options: { topK?: number } = {},
): {
  id: string;
  score: number;
  rerankScore: number;
  originalRank: number;
  tenantId?: string;
  accessGroups?: string[];
}[] {
  const topK = options.topK ?? 5;
  if (typeof topK !== "number" || !Number.isFinite(topK) || topK < 1) {
    throw new RangeError("topK must be a number of at least 1");
  }
  const scores = learnedRerank(query, candidates);
  const scoreById: Record<string, number> = {};
  candidates.forEach((candidate, i) => {
    scoreById[candidate.id] = scores[i] ?? 0;
  });
  const reranked: RerankedId[] = rerankWith(query, candidates, {
    scores: scoreById,
  });
  return reranked.slice(0, topK).map((candidate) => ({
    id: candidate.id,
    score: candidate.score,
    rerankScore: candidate.rerankScore,
    originalRank: candidate.originalRank,
    ...(candidate.tenantId === undefined
      ? {}
      : { tenantId: candidate.tenantId }),
    ...(candidate.accessGroups === undefined
      ? {}
      : { accessGroups: candidate.accessGroups }),
  }));
}

/* -------------------------------------------------------------------------
 * 4. Permission-aware retrieval.
 * ---------------------------------------------------------------------- */

/** How `retrieveForUser` should retrieve. */
export type RetrieveForUserOptions = {
  /** How many candidates to retrieve before the filter runs. The default is 20. */
  candidateCount?: number;
  /** How many results to return. The default is 5. */
  topK?: number;
};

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
// #region retrieve-for-user
export function retrieveForUser(
  query: string,
  user: { id: string; tenantId: string; accessGroups: string[] },
  options: RetrieveForUserOptions = {},
): { id: string; score: number; tenantId?: string; accessGroups?: string[] }[] {
  if (typeof query !== "string") {
    throw new TypeError("retrieveForUser takes a string");
  }
  const candidateCount = options.candidateCount ?? 20;
  const topK = options.topK ?? 5;
  const groups = user.accessGroups;
  // The filter is a *predicate on the index entry*, so it runs inside the
  // search: a forbidden document is never scored and never enters the
  // ranking. That is the difference between "never retrieved" and "retrieved
  // and then hidden".
  const candidates = retrieve(embed(query), corpusIndex(), {
    k: candidateCount,
    filter: (entry) => {
      if (entry.tenantId !== user.tenantId) return false;
      const entryGroups = entry.accessGroups ?? [];
      if (entryGroups.length === 0) return false;
      return entryGroups.some((group) => groups.includes(group));
    },
  });
  // The shared filter is applied again on the survivors, so the rule lives in
  // one place — the shared module — and the lab cannot drift away from it.
  return applyAccessFilter(candidates, groups, {
    tenantId: user.tenantId,
  }).slice(0, topK);
}
// #endregion retrieve-for-user

/* -------------------------------------------------------------------------
 * 5. Index migration.
 * ---------------------------------------------------------------------- */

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
// #region migrate-index
export function migrateIndex(
  source: MigrationIndex,
  target: MigrationIndex,
  options: MigrationOptions = {},
): MigrationReport {
  const batchSize = options.batchSize ?? 10;
  if (
    typeof batchSize !== "number" ||
    !Number.isFinite(batchSize) ||
    batchSize < 1
  ) {
    throw new RangeError("batchSize must be a number of at least 1");
  }
  const now = options.now ?? Date.now;
  const started = now();
  let moved = 0;
  let batches = 0;
  for (let start = 0; start < source.entries.length; start += batchSize) {
    const batch = source.entries.slice(start, start + batchSize);
    for (const entry of batch) {
      target.entries.push({
        id: entry.id,
        vector: [...entry.vector],
        tenantId: entry.tenantId,
        accessGroups: [...entry.accessGroups],
      });
    }
    moved += batch.length;
    batches += 1;
  }
  const durationMs = now() - started;
  return {
    source: source.name,
    target: target.name,
    total: source.entries.length,
    moved,
    batches,
    durationMs,
    cutover: moved === source.entries.length,
  };
}
// #endregion migrate-index

/* -------------------------------------------------------------------------
 * 6. Evaluation.
 * ---------------------------------------------------------------------- */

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
 * Measure the pipeline on the labelled questions of one split.
 *
 * - The "before" numbers are the plain vector search: `embed` the question,
 *   search the index, take the top *k*.
 * - The "after" numbers are the same search with the trained reranker applied.
 * - The metrics are the shared ones: recall@k, MRR and nDCG.
 * - The split defaults to `"test"`, which is held out: the model was fitted on
 *   the `train` split only, and `validation` and `test` were never trained on.
 */
export function evaluate(
  options: { split?: "train" | "validation" | "test"; k?: number } = {},
): EvaluationReport {
  const split = options.split ?? "test";
  if (split !== "train" && split !== "validation" && split !== "test") {
    throw new RangeError("split must be 'train', 'validation' or 'test'");
  }
  const k = options.k ?? 5;
  if (typeof k !== "number" || !Number.isFinite(k) || k < 1) {
    throw new RangeError("k must be a number of at least 1");
  }
  const questions = labelledQuestions(split);
  const index = corpusIndex();

  const before: RankedQuery[] = [];
  const after: RankedQuery[] = [];
  for (const question of questions) {
    const candidates = retrieve(embed(question.text), index, { k });
    before.push({
      ranked: candidates.map((c) => c.id),
      relevant: question.relevantDocIds,
    });
    const scores = learnedRerank(question.text, candidates);
    const scoreById: Record<string, number> = {};
    candidates.forEach((candidate, i) => {
      scoreById[candidate.id] = scores[i] ?? 0;
    });
    const reranked = rerankWith(question.text, candidates, {
      scores: scoreById,
    });
    after.push({
      ranked: reranked.map((c) => c.id),
      relevant: question.relevantDocIds,
    });
  }

  return {
    split,
    questions: questions.length,
    before: retrievalMetrics(before, k),
    after: retrievalMetrics(after, k),
    k,
  };
}

/** What comparing this lab's pipeline with the recorded managed file search found. */
export type ManagedComparisonReport = {
  ours: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
  managed: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
  betterOn: "ours" | "managed";
};

/**
 * Compare this lab's own pipeline with the recorded managed-file-search
 * numbers, on the same held-out split and the same `k`.
 */
export function compareWithManagedFileSearch(): ManagedComparisonReport {
  const recording = loadManagedFileSearchRecording();
  const ours = evaluate({ split: recording.split, k: recording.k }).after;
  return {
    ours,
    managed: recording.managed,
    betterOn: ours.ndcg >= recording.managed.ndcg ? "ours" : "managed",
  };
}

/** The labelled questions of one split, in id order. */
function labelledQuestions(
  split: "train" | "validation" | "test",
): CorpusQuestion[] {
  return loadCorpus().questions.filter((question) => question.split === split);
}

/* -------------------------------------------------------------------------
 * The helpers the lab's own checks use.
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

/** The recorded reranker's scores, read from the shipped fixture. */
export function recordedScores(): ReturnType<typeof loadRecordedScores> {
  return loadRecordedScores();
}

/** The corpus's documents, in id order. */
export function corpusDocuments(): CorpusDocument[] {
  return loadCorpus().documents;
}
