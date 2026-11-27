/**
 * The shared measurement layer for Chapter 10, Chapter 11 and Project B, and
 * for the retrieval pipeline of Chapters 12 to 15 and Project C.
 *
 * Every function here is pure: no I/O, no clock, no network, no dependencies.
 * The Python twin lives in `code/py/shared/metrics/metrics.py`; the two files
 * agree name for name, argument for argument, and value for value, so a reader
 * who moves between the TypeScript and the Python side of the book never meets
 * two different F1 scores for the same data.
 *
 * ## The one rule about undefined numbers
 *
 * A ratio whose denominator is zero has no mathematical value. This module
 * never returns `NaN` and never returns `null`: it returns **0**, and the
 * function that returns it says so in its own docstring. An empty input set
 * therefore returns 0 for every metric, not a division by zero.
 *
 * That choice is deliberate and it is the one the book teaches: "the model
 * never predicted this class" is a fact about the model, not a hole in the
 * arithmetic. A reader who wants to distinguish "undefined" from "defined and
 * equal to zero" can read the confusion counts (`tp`, `fp`, `fn`) that the
 * same functions expose, because a zero precision always comes with
 * `tp + fp === 0` and a zero recall always comes with `tp + fn === 0`.
 *
 * The same rule holds for the three retrieval metrics — `recallAtK`,
 * `meanReciprocalRank` and `ndcg` — which live in this module rather than in
 * a second one, so that a reader looking for "how do I measure this" finds
 * every measurement in the same file.
 */

/** One scored prediction: what the model said, and what was actually true. */
export type PredictionPair = {
  /** The label the model produced. */
  predicted: string;
  /** The label that was actually correct. */
  actual: string;
};

/** The four counts of a two-class problem, with one class treated as positive. */
export type Counts = {
  /** Actual positive, predicted positive. */
  tp: number;
  /** Actual negative, predicted positive. */
  fp: number;
  /** Actual positive, predicted negative. */
  fn: number;
  /** Actual negative, predicted negative. */
  tn: number;
};

/** One class's own row of the confusion matrix, with its scores. */
export type ClassScore = {
  /** The class this row is about. */
  class: string;
  /** How many actual examples carried this class. */
  support: number;
  /** How many predictions carried this class. */
  predicted: number;
  /** TP / (TP + FP). */
  precision: number;
  /** TP / (TP + FN). */
  recall: number;
  /** The harmonic mean of precision and recall. */
  f1: number;
};

/** The confusion matrix and everything the book reads off it. */
export type ConfusionMatrix = {
  /** The class labels, in a stable order (sorted, so two runs agree). */
  classes: string[];
  /**
   * `counts[actualIndex][predictedIndex]`: row = what was true, column = what
   * the model said. The diagonal is the correct answers.
   */
  counts: number[][];
  /** How many pairs the matrix covers. */
  total: number;
  /** Correct answers divided by the total. */
  accuracy: number;
  /** One entry per class, in the same order as `classes`. */
  perClass: ClassScore[];
  /** The unweighted mean of the per-class F1 scores. */
  macroF1: number;
  /** The unweighted mean of the per-class precision scores. */
  macroPrecision: number;
  /** The unweighted mean of the per-class recall scores. */
  macroRecall: number;
};

/** One labelled example that carries a score, for a threshold sweep. */
export type ScoredLabel = {
  /** The model's score for the positive class. Higher means more positive. */
  score: number;
  /** The label that was actually correct. */
  actual: string;
};

/** What one threshold of a sweep produced. */
export type ThresholdPoint = {
  /** The threshold this row was computed at. */
  threshold: number;
  /** The four counts at this threshold. */
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  /** How many examples were called positive at this threshold. */
  predictedPositive: number;
  /** How many examples were actually positive. */
  actualPositive: number;
  /** Correct answers divided by the total. */
  accuracy: number;
  /** TP / (TP + FP). Zero when nothing was called positive. */
  precision: number;
  /** TP / (TP + FN). Zero when nothing was actually positive. */
  recall: number;
  /** The harmonic mean of precision and recall. */
  f1: number;
};

function checkPair(pair: PredictionPair): void {
  if (typeof pair !== "object" || pair === null) {
    throw new TypeError("expected a { predicted, actual } pair");
  }
  if (typeof pair.predicted !== "string" || typeof pair.actual !== "string") {
    throw new TypeError("predicted and actual must both be strings");
  }
}

function checkPairs(pairs: readonly PredictionPair[]): void {
  if (!Array.isArray(pairs)) {
    throw new TypeError("expected an array of { predicted, actual } pairs");
  }
  for (const pair of pairs) checkPair(pair);
}

/**
 * The counts of a two-class problem, with `positiveClass` treated as positive
 * and every other class treated as negative.
 *
 * **Edge cases.**
 * - An empty input set gives all four counts 0.
 * - `positiveClass` never seen in the data is allowed: it simply contributes
 *   nothing, so `tp`, `fp` and `fn` are 0 and `tn` is the whole set.
 */
export function countsFor(
  pairs: readonly PredictionPair[],
  positiveClass: string,
): Counts {
  checkPairs(pairs);
  if (typeof positiveClass !== "string") {
    throw new TypeError("positiveClass must be a string");
  }
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (const pair of pairs) {
    const positive = pair.actual === positiveClass;
    const predicted = pair.predicted === positiveClass;
    if (positive && predicted) tp += 1;
    else if (!positive && predicted) fp += 1;
    else if (positive) fn += 1;
    else tn += 1;
  }
  return { tp, fp, fn, tn };
}

/**
 * The fraction of pairs the model got right.
 *
 * **Edge cases.** An empty input set returns 0 (not `NaN`).
 */
export function accuracy(pairs: readonly PredictionPair[]): number {
  checkPairs(pairs);
  if (pairs.length === 0) return 0;
  let correct = 0;
  for (const pair of pairs) if (pair.predicted === pair.actual) correct += 1;
  return correct / pairs.length;
}

/**
 * Precision: of the pairs the model called positive, how many really were.
 * `TP / (TP + FP)`.
 *
 * **Edge cases.**
 * - An empty input set returns 0.
 * - A zero denominator — the model never called anything positive — returns 0,
 *   not `NaN`. Check `tp + fp === 0` if you need to tell the two apart.
 */
export function precision(
  pairs: readonly PredictionPair[],
  positiveClass: string,
): number {
  const { tp, fp } = countsFor(pairs, positiveClass);
  const denominator = tp + fp;
  return denominator === 0 ? 0 : tp / denominator;
}

/**
 * Recall: of the pairs that really were positive, how many the model found.
 * `TP / (TP + FN)`.
 *
 * **Edge cases.**
 * - An empty input set returns 0.
 * - A zero denominator — nothing was actually positive — returns 0, not `NaN`.
 */
export function recall(
  pairs: readonly PredictionPair[],
  positiveClass: string,
): number {
  const { tp, fn } = countsFor(pairs, positiveClass);
  const denominator = tp + fn;
  return denominator === 0 ? 0 : tp / denominator;
}

/**
 * The F1 score: the harmonic mean of precision and recall, written out as
 * `2 * TP / (2 * TP + FP + FN)` so the arithmetic stays on paper.
 *
 * **Edge cases.**
 * - An empty input set returns 0.
 * - A zero denominator — no true positives and nothing to confuse them with —
 *   returns 0, not `NaN`.
 */
export function f1(
  pairs: readonly PredictionPair[],
  positiveClass: string,
): number {
  const { tp, fp, fn } = countsFor(pairs, positiveClass);
  const denominator = 2 * tp + fp + fn;
  return denominator === 0 ? 0 : (2 * tp) / denominator;
}

/**
 * The confusion matrix, with the scores read off it.
 *
 * `classes` is the sorted list of every label that appears in the data, as
 * either an actual or a predicted label. Pass `classes` yourself to pin the
 * order and to include a label that never appears in the data.
 *
 * **Edge cases.**
 * - An empty input set with no `classes` gives an empty `classes` list, an
 *   empty `counts` grid and `total` 0; every score is 0.
 * - A label in `classes` that never appears in the data gets a row and a column
 *   of zeros and a per-class score of 0.
 * - `counts[actualIndex][predictedIndex]`: the row is what was true, the column
 *   is what the model said.
 */
export function confusionMatrix(
  pairs: readonly PredictionPair[],
  classes?: readonly string[],
): ConfusionMatrix {
  checkPairs(pairs);
  let labels: string[];
  if (classes === undefined) {
    const seen = new Set<string>();
    for (const pair of pairs) {
      seen.add(pair.predicted);
      seen.add(pair.actual);
    }
    labels = [...seen].sort();
  } else {
    if (!Array.isArray(classes)) {
      throw new TypeError("classes must be an array of strings");
    }
    for (const label of classes) {
      if (typeof label !== "string") {
        throw new TypeError("classes must be an array of strings");
      }
    }
    labels = [...new Set(classes)];
  }

  const index = new Map(labels.map((label, i) => [label, i]));
  const counts = labels.map(() => labels.map(() => 0));
  for (const pair of pairs) {
    const row = index.get(pair.actual);
    const column = index.get(pair.predicted);
    // A label outside `classes` is not counted anywhere; `classes` is the
    // reader's declaration of what the task can be about.
    if (row === undefined || column === undefined) continue;
    const line = counts[row];
    if (line === undefined) continue;
    line[column] = (line[column] ?? 0) + 1;
  }

  const total = pairs.length;
  const perClass: ClassScore[] = labels.map((label, i) => {
    const row = counts[i] ?? [];
    const tp = row[i] ?? 0;
    // fn: the class was true but the model said something else.
    let fn = 0;
    for (let j = 0; j < labels.length; j += 1) {
      if (j !== i) fn += row[j] ?? 0;
    }
    // fp: the model said the class but something else was true.
    let fp = 0;
    for (let j = 0; j < labels.length; j += 1) {
      if (j !== i) fp += counts[j]?.[i] ?? 0;
    }
    const support = row.reduce((sum, cell) => sum + cell, 0);
    const predicted = labels.reduce(
      (sum, _label, j) => sum + (counts[j]?.[i] ?? 0),
      0,
    );
    const precisionScore = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recallScore = tp + fn === 0 ? 0 : tp / (tp + fn);
    const denominator = 2 * tp + fp + fn;
    const f1Score = denominator === 0 ? 0 : (2 * tp) / denominator;
    return {
      class: label,
      support,
      predicted,
      precision: precisionScore,
      recall: recallScore,
      f1: f1Score,
    };
  });

  const mean = (values: number[]): number =>
    values.length === 0
      ? 0
      : values.reduce((sum, value) => sum + value, 0) / values.length;

  let correct = 0;
  for (let i = 0; i < labels.length; i += 1) {
    correct += counts[i]?.[i] ?? 0;
  }

  return {
    classes: labels,
    counts,
    total,
    accuracy: total === 0 ? 0 : correct / total,
    perClass,
    macroF1: mean(perClass.map((row) => row.f1)),
    macroPrecision: mean(perClass.map((row) => row.precision)),
    macroRecall: mean(perClass.map((row) => row.recall)),
  };
}

/**
 * Sweep a decision threshold over scored labels and report the metrics at each
 * threshold.
 *
 * An example is called **positive at threshold `t` when its score is greater
 * than or equal to `t`**. That is the tie rule, and it is the one the book's
 * playground uses: a score exactly on the threshold counts as positive.
 *
 * **Edge cases.**
 * - An empty input set gives one row per threshold, all zeros.
 * - An empty `thresholds` list gives an empty sweep. The thresholds are not
 *   sorted or de-duplicated; the rows come back in the order given, so a
 *   reader can pair each row with the slider position that produced it.
 * - A threshold where nothing is called positive gives `precision` 0, and a
 *   threshold where nothing is actually positive gives `recall` 0. Neither is
 *   `NaN`.
 * - `positiveClass` never seen in the data gives `tp`, `fp` and `fn` 0 and
 *   every example counted as `tn`.
 */
export function thresholdSweep(
  items: readonly ScoredLabel[],
  thresholds: readonly number[],
  positiveClass: string,
): ThresholdPoint[] {
  if (!Array.isArray(items)) {
    throw new TypeError("expected an array of { score, actual } items");
  }
  if (!Array.isArray(thresholds)) {
    throw new TypeError("expected an array of thresholds");
  }
  if (typeof positiveClass !== "string") {
    throw new TypeError("positiveClass must be a string");
  }
  for (const item of items) {
    if (
      typeof item !== "object" ||
      item === null ||
      typeof item.score !== "number" ||
      !Number.isFinite(item.score) ||
      typeof item.actual !== "string"
    ) {
      throw new TypeError("expected { score: number, actual: string } items");
    }
  }
  for (const threshold of thresholds) {
    if (typeof threshold !== "number" || !Number.isFinite(threshold)) {
      throw new TypeError("expected finite numeric thresholds");
    }
  }

  const actualPositive = items.filter(
    (item) => item.actual === positiveClass,
  ).length;

  return thresholds.map((threshold) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;
    for (const item of items) {
      const positive = item.actual === positiveClass;
      const predicted = item.score >= threshold;
      if (positive && predicted) tp += 1;
      else if (!positive && predicted) fp += 1;
      else if (positive) fn += 1;
      else tn += 1;
    }
    const predictedPositive = tp + fp;
    return {
      threshold,
      tp,
      fp,
      fn,
      tn,
      predictedPositive,
      actualPositive,
      accuracy: items.length === 0 ? 0 : (tp + tn) / items.length,
      precision: predictedPositive === 0 ? 0 : tp / predictedPositive,
      recall: tp + fn === 0 ? 0 : tp / (tp + fn),
      f1: 2 * tp + fp + fn === 0 ? 0 : (2 * tp) / (2 * tp + fp + fn),
    };
  });
}

/* -------------------------------------------------------------------------
 * The retrieval metrics.
 *
 * These three measure a *ranking*, not a set of labels. The unit of
 * measurement is one query: a ranked list of document ids, and the set of
 * document ids that were relevant to that query. Chapter 14 and Chapter 15
 * use them to compare a plain vector search against a reranked one, and
 * Project C uses them to report what its retrieval actually achieved.
 *
 * The same "undefined is zero" rule as the classification metrics above
 * applies here, and it matters more, because a retrieval pipeline can very
 * easily produce an empty list or a list with nothing relevant in it.
 * ---------------------------------------------------------------------- */

/**
 * One query's ranked results and the documents that were relevant to it.
 *
 * `ranked` is the ids the retrieval returned, best first. `relevant` is the
 * set of ids that answer the query. The two are compared as sets: an id
 * counts as found wherever in the ranking it appears.
 */
export type RankedQuery = {
  /** The ids the retrieval returned, best first. */
  ranked: readonly string[];
  /** The ids that were relevant to the query. */
  relevant: readonly string[];
};

function checkRankedQuery(query: RankedQuery, name: string): void {
  if (query === null || typeof query !== "object") {
    throw new TypeError(`expected a { ranked, relevant } ${name}`);
  }
  if (!Array.isArray(query.ranked) || !Array.isArray(query.relevant)) {
    throw new TypeError(`expected a { ranked, relevant } ${name}`);
  }
  for (const id of [...query.ranked, ...query.relevant]) {
    if (typeof id !== "string") {
      throw new TypeError(`expected string ids in the ${name}`);
    }
  }
}

function checkRankedQueries(queries: readonly RankedQuery[]): void {
  if (!Array.isArray(queries)) {
    throw new TypeError("expected an array of { ranked, relevant } queries");
  }
  for (const query of queries) checkRankedQuery(query, "query");
}

/**
 * Recall at k: of the documents that were relevant, how many the retrieval
 * put in its first `k` results.
 *
 * > `recall@k = |relevant ∩ first k of ranked| / |relevant|`
 *
 * It is the same idea as the classification recall in this module — "of the
 * ones that really mattered, how many did we find?" — measured over a
 * *ranking* instead of over a label. It says nothing about *where* in the
 * first k the relevant documents sat, which is what MRR and nDCG are for.
 *
 * The `k` is the number of results considered, counted from the top. A
 * ranking shorter than `k` is not padded: every id it has is considered, so
 * a three-result ranking measured at k = 5 is measured over three results.
 *
 * **Edge cases.**
 * - An empty input set returns 0.
 * - A zero denominator — the query had **no** relevant documents at all —
 *   returns 0, not `NaN`. Such a query is not evidence of a good or a bad
 *   retrieval; it is a query with nothing to retrieve. Check
 *   `relevant.length === 0` if you need to tell the two apart.
 * - A ranking that contains none of the relevant documents returns 0.
 */
export function recallAtK(queries: readonly RankedQuery[], k: number): number {
  checkRankedQueries(queries);
  if (typeof k !== "number" || !Number.isFinite(k) || k < 1) {
    throw new RangeError("k must be a number of at least 1");
  }
  if (queries.length === 0) return 0;

  let total = 0;
  for (const query of queries) {
    const relevant = new Set(query.relevant);
    if (relevant.size === 0) continue;
    const seen = new Set<string>();
    let found = 0;
    for (const id of query.ranked.slice(0, k)) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (relevant.has(id)) found += 1;
    }
    total += found / relevant.size;
  }
  return total / queries.length;
}

/**
 * Recall at k for callers that keep each query's ids in two parallel lists.
 *
 * This is a thin adapter over {@link recallAtK}, for the chapters that hold a
 * list of rankings and a list of relevant-id lists rather than a list of
 * `{ ranked, relevant }` objects. It exists so those callers can use the one
 * shared metric instead of writing their own loop: the de-duplication, the
 * zero-denominator rule and the mean are defined in exactly one place.
 *
 * A ranking that repeats an id still counts it once, so recall cannot climb
 * above 1. The two lists must have the same length, or the function throws.
 */
export function recallAtKFromLists(
  retrieved: readonly (readonly string[])[],
  relevant: readonly (readonly string[])[],
  k: number,
): number {
  if (!Array.isArray(retrieved) || !Array.isArray(relevant)) {
    throw new TypeError("expected two arrays of id lists");
  }
  if (retrieved.length !== relevant.length) {
    throw new RangeError("expected one relevant list per ranking");
  }
  const queries: RankedQuery[] = retrieved.map((ranked, index) => ({
    ranked,
    relevant: relevant[index] ?? [],
  }));
  return recallAtK(queries, k);
}

/**
 * Mean reciprocal rank: how far down the ranking the first relevant document
 * was, averaged over the queries.
 *
 * > `RR = 1 / (the 1-based position of the first relevant id)`, or 0 when
 * > the ranking holds no relevant id at all.
 * > `MRR = the mean of those RR values`.
 *
 * The reciprocal rank of a first hit is 1, of a second hit is 1/2, of a third
 * is 1/3, and so on. It rewards putting the answer first, and it punishes a
 * retrieval that finds the answer but buries it. Unlike recall@k it looks at
 * the whole ranking, not at the first `k`.
 *
 * **Edge cases.**
 * - An empty input set returns 0.
 * - A query whose ranking holds no relevant id contributes a reciprocal rank
 *   of 0. Its `relevant` set may be empty or may hold ids the retrieval
 *   missed; either way the reciprocal rank is 0, and the mean is taken over
 *   **every** query, so a miss drags the average down rather than being
 *   quietly left out.
 * - The mean is taken over every query, including one with no relevant
 *   documents. Drop such a query before calling the function if you want a
 *   mean over answerable questions only.
 */
export function meanReciprocalRank(queries: readonly RankedQuery[]): number {
  checkRankedQueries(queries);
  if (queries.length === 0) return 0;

  let total = 0;
  for (const query of queries) {
    const relevant = new Set(query.relevant);
    if (relevant.size === 0) continue;
    let reciprocal = 0;
    for (let i = 0; i < query.ranked.length; i += 1) {
      const id = query.ranked[i];
      if (id === undefined) continue;
      if (relevant.has(id)) {
        reciprocal = 1 / (i + 1);
        break;
      }
    }
    total += reciprocal;
  }
  return total / queries.length;
}

/**
 * Normalised discounted cumulative gain: a measure of a ranking that rewards
 * relevant documents **high up** and counts a hit at each position less than
 * a hit above it.
 *
 * > `DCG = sum over the ranked ids of gain(i) / log2(i + 1)`, where `i` is the
 * > 1-based position and `gain(i)` is 1 for a relevant id and 0 for one that
 * > is not.
 * > `nDCG = DCG / IDCG`, where `IDCG` is the DCG of the ideal ranking: the
 * > relevant ids first, in that order.
 *
 * With a binary gain — every relevant document counts the same — this is the
 * form the book uses. It is the metric that says "the answer should be in the
 * first few results", and it is the one Chapter 15 reports when it measures
 * what the reranker bought.
 *
 * **Edge cases.**
 * - An empty input set returns 0.
 * - A zero denominator — the query had **no** relevant documents, so the
 *   ideal ranking is empty and `IDCG` is 0 — returns 0, not `NaN`. Such a
 *   query has nothing to gain, so it contributes 0 to the mean. The mean is
 *   taken over **every** query, so a query with no relevant documents drags
 *   the average down; drop such a query before calling the function if you
 *   want a mean over answerable questions only.
 * - A ranking with no relevant id scores 0.
 */
export function ndcg(queries: readonly RankedQuery[]): number {
  checkRankedQueries(queries);
  if (queries.length === 0) return 0;

  let total = 0;
  for (const query of queries) {
    const relevant = new Set(query.relevant);
    if (relevant.size === 0) continue;

    // DCG of the ranking as it came.
    let dcg = 0;
    const seen = new Set<string>();
    for (let i = 0; i < query.ranked.length; i += 1) {
      const id = query.ranked[i];
      if (id === undefined) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      if (!relevant.has(id)) continue;
      dcg += 1 / Math.log2(i + 2);
    }

    // DCG of the ideal ranking: the relevant ids first. A repeated id in
    // `relevant` is counted once, because a set is what "relevant" means.
    const idealCount = Math.min(relevant.size, query.ranked.length);
    let idcg = 0;
    for (let i = 0; i < idealCount; i += 1) {
      idcg += 1 / Math.log2(i + 2);
    }
    if (idcg === 0) continue;
    total += dcg / idcg;
  }
  return total / queries.length;
}

/**
 * The three retrieval metrics for a set of queries, in one object.
 *
 * A convenience for the places that report all three at once — the Chapter 14
 * lab and Chapter 15's before-and-after — so that a caller cannot accidentally
 * pair one query set with another's numbers.
 */
export type RetrievalMetrics = {
  /** `recallAtK(queries, k)`. */
  recallAtK: number;
  /** `meanReciprocalRank(queries)`. */
  meanReciprocalRank: number;
  /** `ndcg(queries)`. */
  ndcg: number;
};

/**
 * Measure a set of queries with all three retrieval metrics at once.
 *
 * The `k` used for the recall is the one given here, and it is the same `k`
 * every query is measured at. The mean reciprocal rank and the nDCG look at
 * the whole ranking and take no `k`.
 */
export function retrievalMetrics(
  queries: readonly RankedQuery[],
  k: number,
): RetrievalMetrics {
  return {
    recallAtK: recallAtK(queries, k),
    meanReciprocalRank: meanReciprocalRank(queries),
    ndcg: ndcg(queries),
  };
}
