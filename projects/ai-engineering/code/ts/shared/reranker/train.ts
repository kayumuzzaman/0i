/**
 * Train the offline learning-to-rank model used by `shared/reranker`.
 *
 * Run with `pnpm exec tsx shared/reranker/train.ts` from `code/ts`. It reads
 * only the shipped Kestrel corpus and writes `model.json`, the shared artifact
 * both language tracks load. No model is downloaded and no network is used.
 *
 * The Python twin lives in `code/py/shared/reranker/train.py`; the two produce
 * the same artifact, byte for byte. See that file for the model's description.
 * The committed file is that JSON in Biome's layout: run
 * `pnpm exec biome format --write shared/reranker/model.json` afterwards, and
 * `git diff` shows only a change in the model itself.
 */
import { writeFileSync } from "node:fs";
import { retrievalMetrics } from "../metrics/index.ts";
import {
  buildCorpusIndex,
  embed,
  loadCorpus,
  retrieve,
  tokenize,
} from "../retrieval/index.ts";

/** The ordered feature names; kept in the artifact so both tracks agree. */
export const FEATURES = [
  "retrieval_score",
  "coverage",
  "idf_coverage",
  "title_coverage",
  "overlap_log",
  "doc_len_log",
] as const;

const EPOCHS = 400;
const LEARNING_RATE = 0.1;
const L2 = 1e-4;
const CANDIDATES = 40;
const ROUND = 10;
/** Learned weights are pinned to fewer decimals so the two languages agree. */
const WEIGHT_ROUND = 8;

/** Round to `ROUND` decimals, the same way the Python trainer does. */
function round10(value: number): number {
  return Math.round(value * 10 ** ROUND) / 10 ** ROUND;
}

/** Stable logistic function. */
function logistic(z: number): number {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}

type TokenSets = {
  docTokens: Map<string, Set<string>>;
  titleTokens: Map<string, Set<string>>;
};

/** The pinned inverse-document-frequency table over document texts. */
function idfTable(documents: ReturnType<typeof loadCorpus>["documents"]): {
  idf: Record<string, number>;
  defaultIdf: number;
  tokens: TokenSets;
} {
  const n = documents.length;
  const df = new Map<string, number>();
  const docTokens = new Map<string, Set<string>>();
  const titleTokens = new Map<string, Set<string>>();
  for (const document of documents) {
    const tokens = new Set(tokenize(document.text));
    docTokens.set(document.id, tokens);
    titleTokens.set(document.id, new Set(tokenize(document.title)));
    for (const token of tokens) df.set(token, (df.get(token) ?? 0) + 1);
  }
  const idf: Record<string, number> = {};
  for (const token of [...df.keys()].sort()) {
    idf[token] = round10(Math.log((n + 1) / ((df.get(token) ?? 0) + 1)) + 1);
  }
  return {
    idf,
    defaultIdf: round10(Math.log(n + 1) + 1),
    tokens: { docTokens, titleTokens },
  };
}

/** The six pinned features for one (query, candidate) pair. */
function featureVector(
  query: string,
  candidate: { id: string; score: number },
  tokens: TokenSets,
  idf: Record<string, number>,
  defaultIdf: number,
): number[] {
  const q = new Set(tokenize(query));
  const dt = tokens.docTokens.get(candidate.id) ?? new Set<string>();
  const tt = tokens.titleTokens.get(candidate.id) ?? new Set<string>();
  const overlap = [...q].filter((token) => dt.has(token)).sort();
  const sortedQ = [...q].sort();
  const denominator = sortedQ.reduce(
    (sum, token) => sum + (idf[token] ?? defaultIdf),
    0,
  );
  const matched = overlap.reduce(
    (sum, token) => sum + (idf[token] ?? defaultIdf),
    0,
  );
  return [
    candidate.score,
    q.size === 0 ? 0 : overlap.length / q.size,
    denominator === 0 ? 0 : matched / denominator,
    q.size === 0 ? 0 : [...q].filter((token) => tt.has(token)).length / q.size,
    Math.log(1 + overlap.length),
    Math.log(1 + dt.size),
  ];
}

/** Batch gradient descent on the L2-regularised logistic loss. */
function _fit(
  features: number[][],
  labels: number[],
): { weights: number[]; bias: number } {
  const weights = new Array<number>(FEATURES.length).fill(0);
  let bias = 0;
  const n = labels.length;
  for (let epoch = 0; epoch < EPOCHS; epoch += 1) {
    const dw = new Array<number>(FEATURES.length).fill(0);
    let db = 0;
    for (let i = 0; i < n; i += 1) {
      const row = features[i] ?? [];
      const error =
        logistic(bias + row.reduce((s, a, j) => s + a * (weights[j] ?? 0), 0)) -
        (labels[i] ?? 0);
      for (let j = 0; j < row.length; j += 1) {
        dw[j] = (dw[j] ?? 0) + error * (row[j] ?? 0);
      }
      db += error;
    }
    for (let j = 0; j < weights.length; j += 1) {
      weights[j] =
        (weights[j] ?? 0) -
        LEARNING_RATE * ((dw[j] ?? 0) / n + L2 * (weights[j] ?? 0));
    }
    bias = bias - (LEARNING_RATE * db) / n;
  }
  return {
    weights: weights.map(
      (v) => Math.round(v * 10 ** WEIGHT_ROUND) / 10 ** WEIGHT_ROUND,
    ),
    bias: Math.round(bias * 10 ** WEIGHT_ROUND) / 10 ** WEIGHT_ROUND,
  };
}

type RankedQuery = { ranked: string[]; relevant: string[] };

function buildArtifact(): Record<string, unknown> {
  const corpus = loadCorpus();
  const { idf, defaultIdf, tokens } = idfTable(corpus.documents);
  const index = buildCorpusIndex();

  const trainFeatures: number[][] = [];
  const trainLabels: number[] = [];
  for (const question of corpus.questions) {
    if (question.split !== "train") continue;
    const relevant = new Set(question.relevantDocIds);
    for (const candidate of retrieve(embed(question.text), index, {
      k: CANDIDATES,
    })) {
      trainFeatures.push(
        featureVector(question.text, candidate, tokens, idf, defaultIdf),
      );
      trainLabels.push(relevant.has(candidate.id) ? 1 : 0);
    }
  }
  const { weights, bias } = _fit(trainFeatures, trainLabels);
  const score = (
    query: string,
    candidate: { id: string; score: number },
  ): number =>
    Math.round(
      logistic(
        bias +
          featureVector(query, candidate, tokens, idf, defaultIdf).reduce(
            (s, a, j) => s + a * (weights[j] ?? 0),
            0,
          ),
      ) * 1e6,
    ) / 1e6;

  const evaluation: Record<string, unknown> = {};
  for (const split of ["train", "validation", "test"] as const) {
    const before: RankedQuery[] = [];
    const after: RankedQuery[] = [];
    for (const question of corpus.questions.filter((q) => q.split === split)) {
      const candidates = retrieve(embed(question.text), index, { k: 5 });
      before.push({
        ranked: candidates.map((c) => c.id),
        relevant: question.relevantDocIds,
      });
      const scored = [...candidates].sort(
        (a, b) =>
          score(question.text, b) - score(question.text, a) ||
          a.id.localeCompare(b.id),
      );
      after.push({
        ranked: scored.map((c) => c.id),
        relevant: question.relevantDocIds,
      });
    }
    const roundMetrics = (queries: RankedQuery[]): Record<string, number> => {
      const m = retrievalMetrics(queries, 5);
      return {
        recallAtK: Math.round(m.recallAtK * 1e6) / 1e6,
        meanReciprocalRank: Math.round(m.meanReciprocalRank * 1e6) / 1e6,
        ndcg: Math.round(m.ndcg * 1e6) / 1e6,
      };
    };
    evaluation[split] = {
      before: roundMetrics(before),
      after: roundMetrics(after),
      questions: before.length,
      k: 5,
    };
  }

  return {
    _comment:
      "Pinned feature-based learning-to-rank model, trained offline from the shipped Kestrel labels. NOT a transformer cross-encoder: no model was downloaded or run. Trained on the 'train' split only; validation and test are held out. Both language tracks load this one artifact.",
    _checked: "2026-11-25",
    version: "1.0.0",
    task: "binary logistic regression over (question, candidate-document) relevance pairs",
    features: FEATURES,
    // A sorted list of pairs, not an object: JavaScript object key order is
    // numeric-first, Python dict order is insertion order. Pairs agree.
    idf: Object.entries(idf).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    defaultIdf,
    weights,
    bias,
    training: {
      split: "train",
      pairs: trainLabels.length,
      positives: trainLabels.reduce((s, label) => s + label, 0),
      candidates: CANDIDATES,
      epochs: EPOCHS,
      learningRate: LEARNING_RATE,
      l2: L2,
      objective: "L2-regularised logistic log loss, batch gradient descent",
    },
    evaluation,
  };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const artifact = buildArtifact();
  const target = new URL("./model.json", import.meta.url);
  writeFileSync(target, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
  console.log(
    `wrote ${target.pathname}: weights=${JSON.stringify(artifact.weights)} bias=${artifact.bias}`,
  );
}
