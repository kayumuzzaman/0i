/**
 * The shared learned reranker, TypeScript side.
 *
 * `rerank(query, candidates)` returns one score per candidate, in the same
 * order as the candidates. The scores come from a **genuinely trained**,
 * feature-based learning-to-rank model: a binary logistic regression fitted
 * offline from the shipped Kestrel relevance labels. The learned weights, the
 * document-frequency table, the feature order and the held-out measurements
 * are pinned in `model.json`, which both language tracks load.
 *
 * This is **not** a transformer cross-encoder. It does not download or run a
 * neural model. It is a small linear model over six text-derived features,
 * trained with batch gradient descent on the corpus's `train` split and
 * evaluated on the `validation` and `test` splits it never saw. The trainer
 * is `train.ts` (and its Python twin); the artifact is reproducible.
 *
 * Import it like this:
 *
 * ```ts
 * import { rerank, rerankScored } from "../../shared/reranker/index.ts";
 * const scores = rerank("Which service delivers webhooks?", candidates);
 * ```
 *
 * `code/py/shared/reranker/__init__.py` is the Python twin: same artifact,
 * same features, same scores, name for name and value for value.
 */
import { readFileSync } from "node:fs";
import {
  type CorpusDocument,
  loadCorpus,
  tokenize,
} from "../retrieval/index.ts";

/** The ordered feature names, repeated from the artifact for type safety. */
export type FeatureName =
  | "retrieval_score"
  | "coverage"
  | "idf_coverage"
  | "title_coverage"
  | "overlap_log"
  | "doc_len_log";

/** The pinned model artifact. */
export type RerankerModel = {
  _comment: string;
  _checked: string;
  version: string;
  task: string;
  features: FeatureName[];
  /** Pinned inverse document frequency, as sorted [token, value] pairs. */
  idf: [string, number][];
  defaultIdf: number;
  weights: number[];
  bias: number;
  training: {
    split: string;
    pairs: number;
    positives: number;
    candidates: number;
    epochs: number;
    learningRate: number;
    l2: number;
    objective: string;
  };
  evaluation: Record<
    string,
    {
      before: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
      after: { recallAtK: number; meanReciprocalRank: number; ndcg: number };
      questions: number;
      k: number;
    }
  >;
};

const MODEL_FILE = new URL("./model.json", import.meta.url);

let cachedModel: RerankerModel | undefined;
let cachedIdf: Map<string, number> | undefined;
let cachedDocuments: Map<string, CorpusDocument> | undefined;

/** The pinned artifact, read once and cached. */
export function loadModel(): RerankerModel {
  if (cachedModel !== undefined) return cachedModel;
  cachedModel = JSON.parse(readFileSync(MODEL_FILE, "utf8")) as RerankerModel;
  return cachedModel;
}

/** The pinned IDF table as a lookup. */
function idfLookup(): Map<string, number> {
  if (cachedIdf !== undefined) return cachedIdf;
  cachedIdf = new Map(loadModel().idf);
  return cachedIdf;
}

/** The corpus documents by id, for the text-derived features. */
function documentsById(): Map<string, CorpusDocument> {
  if (cachedDocuments !== undefined) return cachedDocuments;
  cachedDocuments = new Map(loadCorpus().documents.map((doc) => [doc.id, doc]));
  return cachedDocuments;
}

/** A scored candidate: the shape the shared retrieval layer produces. */
export type ScoredCandidate = {
  id: string;
  score: number;
  tenantId?: string;
  accessGroups?: string[];
};

/** A candidate after the learned reranker has scored and ordered it. */
export type ScoredResult = ScoredCandidate & {
  /** The model's probability that the document answers the question. */
  rerankScore: number;
  /** Where the candidate sat before the reranker ran, 0 for first. */
  originalRank: number;
};

/**
 * The pinned feature vector for one (query, candidate) pair.
 *
 * A candidate that is not in the shipped corpus gets empty text and title
 * token sets: the model still scores it from the first-stage retrieval score
 * and the document-length term, rather than crashing or inventing text.
 */
export function extractFeatures(
  query: string,
  candidate: ScoredCandidate,
): number[] {
  const model = loadModel();
  const idf = idfLookup();
  const document = documentsById().get(candidate.id);
  const q = new Set(tokenize(query));
  const docTokens = new Set(document ? tokenize(document.text) : []);
  const titleTokens = new Set(document ? tokenize(document.title) : []);
  const sortedQ = [...q].sort();
  const overlap = sortedQ.filter((token) => docTokens.has(token));
  const denominator = sortedQ.reduce(
    (sum, token) => sum + (idf.get(token) ?? model.defaultIdf),
    0,
  );
  const matched = overlap.reduce(
    (sum, token) => sum + (idf.get(token) ?? model.defaultIdf),
    0,
  );
  return [
    candidate.score,
    q.size === 0 ? 0 : overlap.length / q.size,
    denominator === 0 ? 0 : matched / denominator,
    q.size === 0
      ? 0
      : [...q].filter((token) => titleTokens.has(token)).length / q.size,
    Math.log(1 + overlap.length),
    Math.log(1 + docTokens.size),
  ];
}

/** Stable logistic function, identical to the trainer's. */
function logistic(z: number): number {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}

/**
 * The model's probability that this document answers the question.
 *
 * Rounded to six decimals so the TypeScript and Python tracks agree exactly
 * on every score: the two languages' exponentials can differ in the last bit,
 * but not anywhere near the sixth decimal.
 */
export function score(query: string, candidate: ScoredCandidate): number {
  const model = loadModel();
  const features = extractFeatures(query, candidate);
  const z =
    model.bias +
    features.reduce(
      (sum, value, i) => sum + value * (model.weights[i] ?? 0),
      0,
    );
  return Math.round(logistic(z) * 1e6) / 1e6;
}

/**
 * Score every candidate with the trained model.
 *
 * Returns one number per candidate, in the **same order** as the input, so a
 * caller can attach the scores however it likes (the shared retrieval
 * `rerank` takes a score table, for example).
 */
export function rerank(query: string, candidates: ScoredCandidate[]): number[] {
  if (typeof query !== "string") throw new TypeError("query must be a string");
  if (!Array.isArray(candidates)) {
    throw new TypeError("rerank takes an array of candidates");
  }
  return candidates.map((candidate) => score(query, candidate));
}

/**
 * Convenience: score, attach `rerankScore`, and return the candidates sorted
 * best first. Ties are broken by the candidate id in ascending order, then by
 * the original retrieval order, so the result is deterministic.
 */
export function rerankScored(
  query: string,
  candidates: ScoredCandidate[],
): ScoredResult[] {
  const scores = rerank(query, candidates);
  const results: ScoredResult[] = candidates.map((candidate, index) => ({
    ...candidate,
    rerankScore: scores[index] ?? 0,
    originalRank: index,
  }));
  results.sort(
    (a, b) =>
      b.rerankScore - a.rerankScore ||
      a.id.localeCompare(b.id) ||
      a.originalRank - b.originalRank,
  );
  return results;
}

/** The held-out measurements pinned in the artifact, for prose and tests. */
export function heldOutMetrics(): RerankerModel["evaluation"] {
  return loadModel().evaluation;
}
