/**
 * The shared retrieval layer: the one place in the book that turns text into
 * a vector, a vector into a ranking, and a ranking into something a user is
 * allowed to read.
 *
 * Chapter 12 embeds, Chapter 13 stores and searches, Chapter 14 retrieves and
 * generates, Chapter 15 reranks and filters, and Project C does all of it.
 * They all call this module, so they all produce the same numbers for the
 * same query. If each chapter wrote its own chunker or its own recall@k, a
 * reader moving between them would meet two different answers.
 *
 * The Python twin lives in `code/py/shared/retrieval/retrieval.py`. The two
 * agree name for name, argument for argument, and value for value.
 *
 * ## What the embedding here is, and what it is not
 *
 * **This is a lookup over precomputed vectors, not a model running.** The
 * book's pinned embedding model is not downloaded by this module, and no
 * model is executed when you call {@link embed}. The vectors for the shipped
 * corpus live in `code/shared/retrieval/corpus.json` as data, and
 * {@link embed} looks a text up there.
 *
 * That is a deliberate trade for the offline lab: a reader with no model
 * download and no network still gets a working semantic search. It is also an
 * **approximation**, and the book says so wherever it uses one: a hashed
 * bag-of-words projection is not a transformer, and its similarity scores are
 * not the ones a real embedding model would give. The vector is a
 * deterministic function of the text, so the two language tracks agree value
 * for value, and so the labs are reproducible. Chapter 12 is where the real
 * pinned model is introduced and compared with this baseline.
 *
 * ## The one rule about access
 *
 * Permission-aware retrieval **denies by default**. A document is returned
 * only when the caller is in the document's tenant **and** shares at least
 * one access group with it. There is no global administrator, no wildcard
 * group, and no "empty groups means everything". This is the rule the
 * Kestrel dataset's own manifest states, and
 * `code/shared/kestrel/full/acl_cases.jsonl` holds the 400 cases that prove
 * it.
 *
 * Everything here is pure: no I/O beyond reading the shipped corpus once,
 * no clock, no network, no model, no dependencies.
 */

import { readFileSync } from "node:fs";

/* -------------------------------------------------------------------------
 * The types the whole book shares.
 * ---------------------------------------------------------------------- */

/** One retrieved document, with the score that put it where it is. */
export type ScoredId = {
  /** The id of the document or chunk that was retrieved. */
  id: string;
  /** The similarity score, higher means closer. */
  score: number;
  /**
   * The tenant that owns the document, when the caller knows it.
   *
   * The permission filter needs it: the Kestrel rule is "same tenant **and**
   * a shared access group". A candidate without a tenant is denied, because a
   * permission check that cannot see the tenant has nothing to check.
   */
  tenantId?: string;
  /**
   * The access groups that may read the document, when the caller knows them.
   *
   * A candidate without groups is denied, for the same reason: unknown
   * permissions are not permissions.
   */
  accessGroups?: string[];
};

/** One retrieved document after the reranker has had its say. */
export type RerankedId = ScoredId & {
  /** The reranker's own score. Higher means the reranker preferred it. */
  rerankScore: number;
  /** The position it held before the reranker ran, 0 for the first. */
  originalRank: number;
};

/** One document in the corpus, as the shipped data holds it. */
export type CorpusDocument = {
  /** The document id, such as `KES-DOC-001`. */
  id: string;
  /** The document's title. */
  title: string;
  /** The text that was embedded to make the vector. */
  text: string;
  /** The precomputed vector. */
  vector: number[];
  /** The tenant that owns the document. */
  tenantId: string;
  /** The access groups that may read the document. */
  accessGroups: string[];
  /** Whether the document may be retrieved at all. */
  defaultRetrievable: boolean;
};

/** One labelled question in the corpus, as the shipped data holds it. */
export type CorpusQuestion = {
  /** The question id, such as `KES-QUESTION-001`. */
  id: string;
  /** The question text. */
  text: string;
  /** The precomputed vector. */
  vector: number[];
  /** The documents that answer the question. */
  relevantDocIds: string[];
  /** The split the question belongs to: `train`, `validation` or `test`. */
  split: "train" | "validation" | "test";
};

/** The shipped corpus: the documents and the labelled questions. */
export type Corpus = {
  /** How many dimensions every vector has. */
  dimensions: number;
  /** The documents, in id order. */
  documents: CorpusDocument[];
  /** The questions, in id order. */
  questions: CorpusQuestion[];
};

/** A vector index over a corpus: the vectors and their ids, side by side. */
export type VectorIndex = {
  /** The ids, in the order they were given to {@link buildIndex}. */
  ids: string[];
  /** The vectors, in the same order. */
  vectors: number[][];
  /** The tenant that owns each entry, or `undefined` when it is unknown. */
  tenants?: (string | undefined)[];
  /** The access groups that may read each entry, or `undefined`. */
  accessGroups?: (string[] | undefined)[];
  /**
   * Whether each entry may be retrieved, or `undefined` when unknown.
   *
   * A `false` entry is quarantined: {@link searchIndex} never scores it, so
   * no caller can retrieve a document the dataset marks non-retrievable.
   * An index built by hand without this field keeps the old behaviour.
   */
  retrievable?: boolean[];
};

/** One chunk of a document, produced by {@link chunk}. */
export type Chunk = {
  /** The chunk's index within the document, counting from 0. */
  index: number;
  /** The chunk's text. */
  text: string;
  /** The character offset in the original text where the chunk starts. */
  start: number;
  /** The character offset in the original text where the chunk ends. */
  end: number;
  /** The chunk's id: the document id and the chunk index. */
  id: string;
};

/** How {@link chunk} should split the text. */
export type ChunkOptions = {
  /**
   * The chunking strategy.
   *
   * - `"fixed"`: a sliding window of `chunkSize` characters, advancing by
   *   `overlap` characters. The default.
   * - `"sentence"`: split on sentence boundaries, then pack whole sentences
   *   into chunks of at most `chunkSize` characters. A sentence longer than
   *   `chunkSize` is split with the fixed strategy.
   * - `"paragraph"`: split on blank lines, then pack whole paragraphs into
   *   chunks of at most `chunkSize` characters. A paragraph longer than
   *   `chunkSize` is split with the fixed strategy.
   */
  strategy?: "fixed" | "sentence" | "paragraph";
  /**
   * The chunk size in characters. The default is 800, which is roughly the
   * size of a paragraph of a technical document.
   */
  chunkSize?: number;
  /**
   * How many characters two neighbouring chunks share, for the `"fixed"`
   * strategy. The default is 100. Overlap keeps a sentence that straddles a
   * boundary retrievable from at least one chunk.
   */
  overlap?: number;
  /**
   * The id the chunks are numbered under, so a chunk's id is
   * `<documentId>-<index>`. The default is `"doc"`.
   */
  documentId?: string;
};

/** How {@link retrieve} should search. */
export type RetrieveOptions = {
  /**
   * How many results to return. The default is 5.
   */
  k?: number;
  /**
   * A filter applied to the index **before** the ranking is returned. A
   * candidate is kept only when the filter says so. This is where the
   * permission filter goes: a document the caller may not read must never
   * reach the ranking at all, not be hidden afterwards.
   */
  filter?: (entry: {
    id: string;
    vector: number[];
    tenantId?: string;
    accessGroups?: string[];
  }) => boolean;
};

/** How {@link rerank} should re-order the candidates. */
export type RerankOptions = {
  /**
   * The recorded reranker's scores, keyed by candidate id.
   *
   * The book's pinned cross-encoder is not downloaded: its scores for the
   * shipped corpus are recorded and shipped, so the step runs offline. A
   * candidate with no recorded score keeps its retrieval score and sorts
   * after every candidate that has one.
   */
  scores?: Record<string, number>;
  /**
   * How many results to keep. The default is every candidate.
   */
  k?: number;
  /**
   * The highest rerank score the reranker may give. The default is no limit.
   */
  minScore?: number;
};

/** How {@link applyAccessFilter} should decide. */
export type AccessFilterOptions = {
  /**
   * The caller's tenant.
   *
   * **Required in practice: a missing tenant denies everything.** The full
   * Kestrel rule is "same tenant AND a shared access group"; the group half
   * alone would leak across tenants, so {@link applyAccessFilter} fails closed
   * when this is absent or empty. A document's tenant is read from the index.
   */
  tenantId?: string;
  /**
   * The groups the document needs. A document with no groups, or with groups
   * that are not known to the caller, is denied. There is no wildcard.
   */
  requiredGroups?: readonly string[];
};

/* -------------------------------------------------------------------------
 * The shipped corpus.
 * ---------------------------------------------------------------------- */

const CORPUS_FILE = new URL(
  "../../../shared/retrieval/corpus.json",
  import.meta.url,
);

type RawEntry = {
  kind: "document" | "question";
  id: string;
  text: string;
  vector: number[];
  title?: string;
  tenant_id?: string;
  access_groups?: string[];
  default_retrievable?: boolean;
  relevant_doc_ids?: string[];
  split?: "train" | "validation" | "test";
};

let cachedCorpus: Corpus | undefined;

/**
 * The shipped corpus, read once and cached.
 *
 * The file is `code/shared/retrieval/corpus.json`: the book's Kestrel
 * documents and its 100 labelled questions, each with the vector that was
 * precomputed for it. It is the same file the Python track reads, so the two
 * languages cannot disagree about a vector.
 */
export function loadCorpus(): Corpus {
  if (cachedCorpus !== undefined) return cachedCorpus;
  const raw = JSON.parse(readFileSync(CORPUS_FILE, "utf8")) as {
    dimensions: number;
    entries: RawEntry[];
  };
  const documents: CorpusDocument[] = [];
  const questions: CorpusQuestion[] = [];
  for (const entry of raw.entries) {
    if (entry.kind === "document") {
      documents.push({
        id: entry.id,
        title: entry.title ?? entry.id,
        text: entry.text,
        vector: entry.vector,
        tenantId: entry.tenant_id ?? "",
        accessGroups: entry.access_groups ?? [],
        defaultRetrievable: entry.default_retrievable ?? true,
      });
    } else {
      questions.push({
        id: entry.id,
        text: entry.text,
        vector: entry.vector,
        relevantDocIds: entry.relevant_doc_ids ?? [],
        split: entry.split ?? "train",
      });
    }
  }
  cachedCorpus = {
    dimensions: raw.dimensions,
    documents,
    questions,
  };
  return cachedCorpus;
}

/* -------------------------------------------------------------------------
 * The hashing that makes the shipped vectors reproducible.
 *
 * A 64-bit FNV-1a digest of a token, folded into one of `DIMENSIONS` buckets
 * with a sign taken from the top bit. It is the same digest the shared
 * prompt builder uses for `promptHash`, so the two modules share one
 * primitive, and it is easy to write in any language: it is a multiply, an
 * xor and a mask.
 *
 * This is a **hashed bag of words**, not a learned embedding. It has no
 * synonymy and no order, and it is the baseline Chapter 12 compares the real
 * model against.
 * ---------------------------------------------------------------------- */

/** The number of dimensions every vector in the shipped corpus has. */
export const DIMENSIONS = 64;

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;

/** The 64-bit FNV-1a digest of a UTF-8 string. */
function fnv1a64(text: string): bigint {
  const bytes = new TextEncoder().encode(text);
  let hash = FNV_OFFSET;
  for (const byte of bytes) {
    hash = (hash ^ BigInt(byte)) & FNV_MASK;
    hash = (hash * FNV_PRIME) & FNV_MASK;
  }
  return hash;
}

/** The lowercased word tokens of a text: runs of letters and digits. */
export function tokenize(text: string): string[] {
  if (typeof text !== "string") throw new TypeError("text must be a string");
  const matches = text.toLowerCase().match(/[a-z0-9]+/g);
  return matches ?? [];
}

/**
 * The hashed vector of a text.
 *
 * Every token contributes `+1` or `-1` to one of `DIMENSIONS` buckets, the
 * bucket chosen by the token's FNV-1a digest and the sign by the digest's
 * top bit. The vector is then scaled to unit length, so a cosine similarity
 * is a plain dot product and the scores do not grow with the length of the
 * text.
 *
 * A text with no tokens at all — an empty string, or a string of punctuation
 * — has the zero vector, and its similarity to anything is 0.
 *
 * This is the function that produced the shipped corpus's vectors. It is
 * exposed so that a caller can embed a text the corpus does not hold and
 * still get the same answer the corpus would have given.
 */
export function hashVector(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  for (const token of tokenize(text)) {
    const hash = fnv1a64(token);
    const bucket = Number(hash % BigInt(DIMENSIONS));
    const negative = (hash >> 63n) & 1n;
    vector[bucket] = (vector[bucket] ?? 0) + (negative === 0n ? 1 : -1);
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

/**
 * The cosine similarity of two vectors: the cosine of the angle between them.
 *
 * It is 1 for two vectors pointing the same way, 0 for two at right angles
 * and -1 for two pointing opposite ways. Two zero vectors have no direction
 * at all, so their similarity is defined here as **0**, not `NaN`.
 *
 * **Edge cases.**
 * - Vectors of different lengths are compared over their **common prefix**:
 *   both are truncated to the shorter one. That is the Matryoshka rule, so a
 *   vector truncated to `d` dimensions scores against a full vector as if it
 *   were a `d`-dimensional vector all along.
 * - A zero vector against anything scores 0.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b)) {
    throw new TypeError("cosineSimilarity takes two arrays of numbers");
  }
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/* -------------------------------------------------------------------------
 * The embedding lookup.
 * ---------------------------------------------------------------------- */

/**
 * The vector the corpus holds for a text.
 *
 * **This is a lookup over precomputed vectors, not a model running.** The
 * book's pinned embedding model is not downloaded by this module and no model
 * is executed here. The vectors for the shipped corpus live in
 * `code/shared/retrieval/corpus.json` as data.
 *
 * The rule is:
 *
 * 1. If the text is in the corpus — matched exactly, after trimming trailing
 *    whitespace — the stored vector is returned unchanged.
 * 2. Otherwise the **nearest stored vector** is returned: the one with the
 *    highest cosine similarity to the text's own hashed vector, with ties
 *    broken by the entry's id in ascending order. So the answer is
 *    deterministic: the same unknown text gives the same vector on every run
 *    and in both languages.
 *
 * The second rule is what makes the labs usable without a model: a reader can
 * type a question that is not in the corpus and still get a vector to search
 * with. It is also an **approximation** — the returned vector belongs to a
 * *different* text, so it is a neighbour's vector, not the caller's. That is
 * stated here because a reader deserves to know it.
 *
 * **Edge cases.**
 * - An empty text returns the nearest stored vector, computed the same way.
 * - The corpus is never empty in this book, so there is always a nearest.
 */
export function embed(text: string): number[] {
  if (typeof text !== "string") throw new TypeError("text must be a string");
  const corpus = loadCorpus();
  const trimmed = text.trim();
  for (const document of corpus.documents) {
    if (document.text === trimmed) return [...document.vector];
  }
  for (const question of corpus.questions) {
    if (question.text === trimmed) return [...question.vector];
  }
  return nearestStoredVector(trimmed, corpus);
}

/**
 * The nearest stored vector to a text, by cosine similarity.
 *
 * The tie-break is the entry id in ascending order, so two entries with the
 * same score always resolve the same way.
 */
function nearestStoredVector(text: string, corpus: Corpus): number[] {
  const own = hashVector(text);
  let bestId: string | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestVector: number[] = [];
  const consider = (id: string, vector: number[]): void => {
    const score = cosineSimilarity(own, vector);
    if (bestId === undefined || score > bestScore) {
      bestId = id;
      bestScore = score;
      bestVector = vector;
    } else if (score === bestScore && id < bestId) {
      bestId = id;
      bestScore = score;
      bestVector = vector;
    }
  };
  for (const document of corpus.documents)
    consider(document.id, document.vector);
  for (const question of corpus.questions)
    consider(question.id, question.vector);
  return [...bestVector];
}

/**
 * The vectors for several texts, in the order the texts were given.
 *
 * Each text goes through {@link embed} on its own, so a batch and a loop over
 * single calls give the same vectors in the same order.
 */
export function embedBatch(texts: string[]): number[][] {
  if (!Array.isArray(texts)) {
    throw new TypeError("embedBatch takes an array of strings");
  }
  return texts.map((text) => embed(text));
}

/* -------------------------------------------------------------------------
 * The chunker.
 * ---------------------------------------------------------------------- */

const SENTENCE_END = /[.!?](?:\s|$)/;

/**
 * Split a text into chunks.
 *
 * Three strategies, chosen with the `strategy` option:
 *
 * - `"fixed"` (the default): a sliding window of `chunkSize` characters that
 *   advances by `chunkSize - overlap` characters. Two neighbouring chunks
 *   share `overlap` characters, so a sentence that straddles a boundary is
 *   still whole in at least one of them.
 * - `"sentence"`: the text is cut at sentence boundaries and whole sentences
 *   are packed into chunks of at most `chunkSize` characters. A sentence
 *   longer than `chunkSize` is cut with the fixed strategy.
 * - `"paragraph"`: the text is cut at blank lines and whole paragraphs are
 *   packed into chunks of at most `chunkSize` characters. A paragraph longer
 *   than `chunkSize` is cut with the fixed strategy.
 *
 * The chunking is deterministic and depends on nothing but the text and the
 * options, so the two language tracks cut the same chunks.
 *
 * **Edge cases.**
 * - An empty text gives no chunks at all, not one empty chunk.
 * - A `chunkSize` below 1 is refused.
 * - An `overlap` at or above the `chunkSize` is refused, because the window
 *   would never advance.
 * - The `start` and `end` offsets are character offsets into the original
 *   text, so a reader can find the chunk again in the source.
 */
export function chunk(text: string, options: ChunkOptions = {}): Chunk[] {
  if (typeof text !== "string") throw new TypeError("text must be a string");
  const strategy = options.strategy ?? "fixed";
  if (
    strategy !== "fixed" &&
    strategy !== "sentence" &&
    strategy !== "paragraph"
  ) {
    throw new RangeError("strategy must be 'fixed', 'sentence' or 'paragraph'");
  }
  const chunkSize = options.chunkSize ?? 800;
  if (typeof chunkSize !== "number" || !Number.isFinite(chunkSize)) {
    throw new TypeError("chunkSize must be a number of at least 1");
  }
  if (chunkSize < 1) {
    throw new RangeError("chunkSize must be a number of at least 1");
  }
  const overlap = options.overlap ?? 100;
  if (typeof overlap !== "number" || !Number.isFinite(overlap)) {
    throw new TypeError("overlap must be a nonnegative number");
  }
  if (overlap < 0) {
    throw new RangeError("overlap must be a nonnegative number");
  }
  if (strategy === "fixed" && overlap >= chunkSize) {
    throw new RangeError("overlap must be smaller than chunkSize");
  }
  const documentId = options.documentId ?? "doc";
  if (text.length === 0) return [];

  const pieces =
    strategy === "fixed"
      ? fixedPieces(text, chunkSize, overlap)
      : packedPieces(
          text,
          chunkSize,
          strategy === "sentence" ? sentenceSpans(text) : paragraphSpans(text),
        );

  return pieces.map((piece, index) => ({
    index,
    text: piece.text,
    start: piece.start,
    end: piece.end,
    id: `${documentId}-${index}`,
  }));
}

/** One piece of a text, with the offsets it came from. */
type Span = {
  text: string;
  start: number;
  end: number;
};

/** The fixed-strategy sliding window. */
function fixedPieces(text: string, chunkSize: number, overlap: number): Span[] {
  const pieces: Span[] = [];
  const step = chunkSize - overlap;
  for (let start = 0; start < text.length; start += step) {
    const end = Math.min(start + chunkSize, text.length);
    pieces.push({ text: text.slice(start, end), start, end });
    if (end === text.length) break;
  }
  return pieces;
}

/** The offsets of the text's sentences. */
function sentenceSpans(text: string): Span[] {
  const spans: Span[] = [];
  let start = 0;
  while (start < text.length) {
    const rest = text.slice(start);
    const match = SENTENCE_END.exec(rest);
    if (match === null) break;
    // `match[0]` is the punctuation and the whitespace after it; the sentence
    // itself ends at the punctuation.
    const end = start + match.index + match[0].trimEnd().length;
    pushSpan(spans, text, start, end);
    start = end;
    // Skip the whitespace that followed the punctuation.
    while (start < text.length && /\s/.test(text[start] ?? "")) start += 1;
  }
  if (start < text.length) pushSpan(spans, text, start, text.length);
  return spans;
}

/** Push a trimmed span of the text, if it holds anything. */
function pushSpan(
  spans: Span[],
  text: string,
  start: number,
  end: number,
): void {
  const raw = text.slice(start, end);
  const trimmed = raw.trim();
  if (trimmed.length === 0) return;
  const offset = raw.indexOf(trimmed);
  spans.push({
    text: trimmed,
    start: start + offset,
    end: start + offset + trimmed.length,
  });
}

/** The offsets of the text's paragraphs. */
function paragraphSpans(text: string): Span[] {
  const spans: Span[] = [];
  const pattern = /\S[\s\S]*?(?=\n\s*\n|$)/g;
  let match = pattern.exec(text);
  while (match !== null) {
    pushSpan(spans, text, match.index, match.index + match[0].length);
    match = pattern.exec(text);
  }
  return spans;
}

/**
 * Pack spans into chunks of at most `chunkSize` characters.
 *
 * A span longer than `chunkSize` is cut with the fixed strategy, so a chunk
 * is never longer than `chunkSize`.
 */
function packedPieces(text: string, chunkSize: number, spans: Span[]): Span[] {
  const pieces: Span[] = [];
  let current: Span[] = [];
  let currentLength = 0;
  const flush = (): void => {
    if (current.length === 0) return;
    const start = current[0]?.start ?? 0;
    const last = current[current.length - 1];
    const end = last?.end ?? start;
    pieces.push({ text: text.slice(start, end), start, end });
    current = [];
    currentLength = 0;
  };
  for (const span of spans) {
    if (span.text.length > chunkSize) {
      flush();
      for (const piece of fixedPieces(span.text, chunkSize, 0)) {
        pieces.push({
          text: piece.text,
          start: span.start + piece.start,
          end: span.start + piece.end,
        });
      }
      continue;
    }
    if (currentLength + span.text.length > chunkSize && currentLength > 0) {
      flush();
    }
    current.push(span);
    currentLength += span.text.length;
  }
  flush();
  return pieces;
}

/* -------------------------------------------------------------------------
 * The index.
 * ---------------------------------------------------------------------- */

/**
 * Build a vector index from vectors and their ids.
 *
 * The index is a plain, exact structure: the ids and the vectors, side by
 * side. Chapter 13 replaces it with an HNSW index, and Chapter 13's exercise
 * proves the two return the same neighbours on the shipped corpus.
 *
 * **Edge cases.**
 * - The two lists must be the same length, or the index would pair a vector
 *   with the wrong id.
 * - An empty pair of lists gives an empty index, and searching it gives no
 *   results.
 * - `tenants` and `accessGroups`, when given, must be the same length as the
 *   vectors. They are what lets the access filter know a document's tenant
 *   and its groups.
 */
export function buildIndex(
  vectors: number[][],
  ids: string[],
  access?: {
    tenants?: (string | undefined)[];
    accessGroups?: (string[] | undefined)[];
    retrievable?: boolean[];
  },
): VectorIndex {
  if (!Array.isArray(vectors) || !Array.isArray(ids)) {
    throw new TypeError(
      "buildIndex takes an array of vectors and an array of ids",
    );
  }
  if (vectors.length !== ids.length) {
    throw new RangeError("buildIndex needs one id per vector");
  }
  for (const id of ids) {
    if (typeof id !== "string") throw new TypeError("ids must be strings");
  }
  const index: VectorIndex = {
    ids: [...ids],
    vectors: vectors.map((vector) => [...vector]),
  };
  if (access?.tenants !== undefined) {
    if (access.tenants.length !== ids.length) {
      throw new RangeError("buildIndex needs one tenant per vector");
    }
    index.tenants = [...access.tenants];
  }
  if (access?.accessGroups !== undefined) {
    if (access.accessGroups.length !== ids.length) {
      throw new RangeError("buildIndex needs one group list per vector");
    }
    index.accessGroups = access.accessGroups.map((groups) =>
      groups === undefined ? undefined : [...groups],
    );
  }
  if (access?.retrievable !== undefined) {
    if (access.retrievable.length !== ids.length) {
      throw new RangeError("buildIndex needs one retrievable flag per vector");
    }
    index.retrievable = [...access.retrievable];
  }
  return index;
}

/**
 * Build an index over the shipped corpus, with each document's access data
 * and its retrievability flag.
 *
 * The flag is the first half of the dataset's deny-by-default contract: a
 * document whose `default_retrievable` is false — the planted prompt-injection
 * fixture, a draft, a quarantined note — is tagged here and skipped by
 * {@link searchIndex}. It is never scored and never reaches a ranking, however
 * the caller's groups line up. The second half is {@link applyAccessFilter}.
 *
 * All documents remain in the index's `ids` and `vectors`, because Chapter
 * 13's HNSW walk draws the graph over the whole corpus. Only search skips the
 * quarantined ones.
 */
export function buildCorpusIndex(): VectorIndex {
  const corpus = loadCorpus();
  return buildIndex(
    corpus.documents.map((document) => document.vector),
    corpus.documents.map((document) => document.id),
    {
      tenants: corpus.documents.map((document) => document.tenantId),
      accessGroups: corpus.documents.map((document) => document.accessGroups),
      retrievable: corpus.documents.map(
        (document) => document.defaultRetrievable,
      ),
    },
  );
}

/**
 * Search an index for the `k` nearest neighbours of a query vector.
 *
 * The search is **exact and brute force**: every vector is compared with the
 * query and the best `k` are returned, best first. It is the baseline the
 * approximate indexes of Chapter 13 are measured against.
 *
 * The order is total and deterministic: results come back by descending
 * score, and two entries with the same score come back in the order they
 * were put in the index. So two runs of the same search give the same list.
 *
 * The filter, when there is one, is applied **before** the ranking is
 * built, not after. A filtered-out document is never scored, never ranked
 * and never returned: it is not retrieved and then hidden, it is never
 * retrieved. That is what makes the permission filter safe rather than
 * merely tidy.
 *
 * **Edge cases.**
 * - A `k` below 1 is refused.
 * - An empty index gives no results.
 * - A filter that rejects everything gives no results.
 */
export function searchIndex(
  index: VectorIndex,
  query: number[],
  k: number,
  filter?: (entry: {
    id: string;
    vector: number[];
    tenantId?: string;
    accessGroups?: string[];
  }) => boolean,
): ScoredId[] {
  if (index === null || typeof index !== "object") {
    throw new TypeError("searchIndex takes a vector index");
  }
  if (!Array.isArray(query)) {
    throw new TypeError("the query must be an array of numbers");
  }
  if (typeof k !== "number" || !Number.isFinite(k) || k < 1) {
    throw new RangeError("k must be a number of at least 1");
  }
  const scored: ScoredId[] = [];
  for (let i = 0; i < index.ids.length; i += 1) {
    const id = index.ids[i];
    const vector = index.vectors[i];
    if (id === undefined || vector === undefined) continue;
    // A document the dataset marks non-retrievable is never scored, so it
    // cannot reach a ranking by accident. Deny by default.
    if (index.retrievable?.[i] === false) continue;
    const tenant = index.tenants?.[i];
    const groups = index.accessGroups?.[i];
    if (
      filter !== undefined &&
      !filter({
        id,
        vector,
        ...(tenant === undefined ? {} : { tenantId: tenant }),
        ...(groups === undefined ? {} : { accessGroups: groups }),
      })
    ) {
      continue;
    }
    scored.push({
      id,
      score: cosineSimilarity(query, vector),
      ...(tenant === undefined ? {} : { tenantId: tenant }),
      ...(groups === undefined ? {} : { accessGroups: groups }),
    });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return index.ids.indexOf(a.id) - index.ids.indexOf(b.id);
  });
  return scored.slice(0, k);
}

/**
 * Retrieve the top `k` documents for a query, with the score alongside the id.
 *
 * This is {@link searchIndex} with the corpus's own access information
 * available to the filter, which is what a caller wants in practice: the
 * index carries each document's tenant and access groups, so the filter can
 * apply the full Kestrel rule — same tenant **and** a shared group.
 *
 * The query is a **vector**, not a string: call {@link embed} on the text
 * first. Keeping the two apart is what lets a caller embed once and search
 * many times, and it is what lets Chapter 13 swap the search without
 * touching the query.
 *
 * **Edge cases.**
 * - The same as {@link searchIndex}: a `k` below 1 is refused, and an empty
 *   index gives no results.
 */
export function retrieve(
  query: number[],
  index: VectorIndex,
  options: RetrieveOptions = {},
): ScoredId[] {
  const k = options.k ?? 5;
  return searchIndex(index, query, k, options.filter);
}

/* -------------------------------------------------------------------------
 * The permission filter.
 * ---------------------------------------------------------------------- */

/**
 * Keep only the candidates the caller is allowed to read.
 *
 * The rule is the one the Kestrel dataset's own manifest states, and it is a
 * **deny by default** rule:
 *
 * > a document is allowed when the caller is in the document's tenant **and**
 * > shares at least one access group with it.
 *
 * There is no global administrator and no wildcard group. A document with no
 * access groups is denied to everyone, and a caller with no groups is denied
 * everything.
 *
 * The `groups` argument is the caller's groups and the `tenantId` option is
 * the caller's tenant. **A missing tenant fails closed:** with no tenant to
 * check, the group half of the rule alone would let a reader with the right
 * group see a document from another tenant, so the filter returns nothing.
 *
 * The filter reads each candidate's own tenant and groups. A candidate that
 * carries neither is **denied**, because a permission check that cannot see
 * the document's tenant has nothing to check. That is the safe direction: a
 * candidate whose permissions are unknown is not returned.
 *
 * The candidates come back in the order they were given, and the ones that
 * were dropped are simply gone.
 *
 * **Edge cases.**
 * - An empty candidate list gives an empty list.
 * - A caller with no groups, or with no tenant, gives an empty list.
 * - The `requiredGroups` option overrides the document's own groups, for the
 *   case where the caller knows better than the index does.
 */
export function applyAccessFilter(
  candidates: ScoredId[],
  groups: readonly string[],
  options: AccessFilterOptions = {},
): ScoredId[] {
  if (!Array.isArray(candidates)) {
    throw new TypeError("applyAccessFilter takes an array of candidates");
  }
  if (!Array.isArray(groups)) {
    throw new TypeError("applyAccessFilter takes an array of groups");
  }
  const granted = new Set(groups);
  if (granted.size === 0) return [];
  // No caller tenant means the check cannot cover the tenant boundary. The
  // safe answer is to allow nothing, not to fall back to groups only.
  const callerTenant = options.tenantId;
  if (typeof callerTenant !== "string" || callerTenant.length === 0) return [];

  const required = options.requiredGroups;
  return candidates.filter((candidate) => {
    if (candidate === null || typeof candidate !== "object") return false;
    const tenant = candidate.tenantId;
    const candidateGroups = candidate.accessGroups;
    // A candidate that carries no permissions of its own cannot be cleared.
    if (tenant === undefined || candidateGroups === undefined) return false;
    if (tenant !== callerTenant) return false;
    const needed = required ?? candidateGroups;
    if (needed.length === 0) return false;
    return needed.some((group) => granted.has(group));
  });
}

/**
 * The caller whose tenant and groups decide what may be retrieved.
 */
export type RetrievalUser = {
  /** The tenant the caller belongs to. */
  tenantId: string;
  /** The access groups the caller belongs to. */
  accessGroups: readonly string[];
};

/**
 * Build the Kestrel read rule as a predicate over an index entry.
 *
 * This is the same deny-by-default rule as {@link applyAccessFilter} — same
 * tenant **and** at least one shared access group — but shaped for the
 * `filter` option of {@link searchIndex} / {@link retrieve}. Using it there
 * means a forbidden document is never scored or ranked, not retrieved and
 * then hidden. Callers that also use `applyAccessFilter` get the same verdict
 * twice, from the one shared definition.
 *
 * **Edge cases.** A caller with no tenant or no groups allows nothing; an
 * entry with no tenant, no groups, or a different tenant is denied.
 */
export function accessPredicate(
  user: RetrievalUser,
): (entry: { tenantId?: string; accessGroups?: string[] }) => boolean {
  const granted = new Set(user.accessGroups ?? []);
  return (entry) => {
    const tenant = entry?.tenantId;
    if (
      typeof user.tenantId !== "string" ||
      user.tenantId.length === 0 ||
      tenant !== user.tenantId
    ) {
      return false;
    }
    const groups = entry?.accessGroups ?? [];
    if (granted.size === 0 || groups.length === 0) return false;
    return groups.some((group) => granted.has(group));
  };
}

/* -------------------------------------------------------------------------
 * The reranker.
 * ---------------------------------------------------------------------- */

/**
 * Re-order the candidates with the recorded reranker's scores.
 *
 * **This is a lookup over recorded scores, not a cross-encoder running.** The
 * book's pinned reranker is not downloaded: its scores for the shipped corpus
 * are recorded and shipped, so the step runs offline. The scores come in
 * through the `scores` option, keyed by candidate id.
 *
 * The result is ordered by the reranker's score, highest first. A candidate
 * with **no** recorded score keeps its retrieval score and sorts after every
 * candidate that has one — it is not dropped, and it is not given a fake
 * score of 0 that would look like a deliberate verdict.
 *
 * The `originalRank` of each result is the position it held before the
 * reranker ran, counting from 0, so a reader can see what moved.
 *
 * **Edge cases.**
 * - An empty candidate list gives an empty list.
 * - With no `scores` at all, the candidates come back in their original
 *   order, each with a rerank score of 0.
 * - The `k` option keeps the first `k` results after the re-ordering.
 * - The `minScore` option drops every candidate whose rerank score is below
 *   it.
 */
export function rerank(
  query: string,
  candidates: ScoredId[],
  options: RerankOptions = {},
): RerankedId[] {
  if (typeof query !== "string") throw new TypeError("query must be a string");
  if (!Array.isArray(candidates)) {
    throw new TypeError("rerank takes an array of candidates");
  }
  const scores = options.scores ?? {};
  const originalRanks = new Map<string, number>();
  candidates.forEach((candidate, index) => {
    if (candidate !== null && typeof candidate === "object") {
      originalRanks.set(candidate.id, index);
    }
  });

  const reranked: RerankedId[] = candidates.map((candidate, index) => {
    const recorded = scores[candidate.id];
    const hasScore = typeof recorded === "number" && Number.isFinite(recorded);
    return {
      id: candidate.id,
      score: candidate.score,
      rerankScore: hasScore ? recorded : 0,
      originalRank: originalRanks.get(candidate.id) ?? index,
    };
  });

  reranked.sort((a, b) => {
    const aScored = typeof scores[a.id] === "number";
    const bScored = typeof scores[b.id] === "number";
    // A candidate with no recorded score sorts after every one that has one.
    if (aScored !== bScored) return aScored ? -1 : 1;
    if (b.rerankScore !== a.rerankScore) return b.rerankScore - a.rerankScore;
    return a.originalRank - b.originalRank;
  });

  const minScore = options.minScore;
  const kept =
    minScore === undefined
      ? reranked
      : reranked.filter((candidate) => candidate.rerankScore >= minScore);
  const k = options.k;
  return k === undefined ? kept : kept.slice(0, k);
}

/* -------------------------------------------------------------------------
 * Anomaly detection over the embedding space.
 * ---------------------------------------------------------------------- */

export type AnomalyScore = {
  isAnomaly: boolean;
  distance: number;
};

/**
 * How far a vector sits from a centroid, in cosine distance (`1 -
 * cosineSimilarity`), and whether that distance clears a threshold.
 *
 * Cosine distance ranges from 0 (identical direction) to 2 (opposite
 * direction), so `threshold` is read on that same scale.
 *
 * **Edge cases.**
 * - A `threshold` of 0 flags every vector that is not identical in direction
 *   to the centroid.
 * - `distance === threshold` is NOT an anomaly: the check is strictly
 *   greater than, so a vector exactly at the threshold is still "normal".
 */
export function anomalyScore(
  vector: number[],
  centroid: number[],
  threshold: number,
): AnomalyScore {
  if (!Array.isArray(vector) || !Array.isArray(centroid)) {
    throw new TypeError("anomalyScore takes two arrays of numbers");
  }
  if (typeof threshold !== "number" || !Number.isFinite(threshold)) {
    throw new TypeError("threshold must be a finite number");
  }
  const distance = 1 - cosineSimilarity(vector, centroid);
  return { isAnomaly: distance > threshold, distance };
}

/**
 * The mean vector of a set of vectors, dimension by dimension — the centroid
 * `anomalyScore` compares against.
 *
 * **Edge cases.**
 * - An empty list of vectors throws, because a centroid of nothing is
 *   undefined, not zero.
 */
export function centroid(vectors: number[][]): number[] {
  if (!Array.isArray(vectors) || vectors.length === 0) {
    throw new TypeError("centroid needs at least one vector");
  }
  const dims = vectors[0].length;
  const sums = new Array(dims).fill(0);
  for (const vector of vectors) {
    for (let i = 0; i < dims; i += 1) {
      sums[i] += vector[i] ?? 0;
    }
  }
  return sums.map((sum) => sum / vectors.length);
}
