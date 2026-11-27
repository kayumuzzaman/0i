// Dependency-free teaching implementations, not a general statistics library.
function vector(xs: readonly number[]): void {
  if (xs.length === 0 || xs.some((x) => !Number.isFinite(x))) {
    throw new RangeError("expected a nonempty finite vector");
  }
}
function count(n: number): void {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError("expected a nonnegative count");
}
// #region vectors
export function dot(a: readonly number[], b: readonly number[]): number {
  vector(a);
  vector(b);
  if (a.length !== b.length) throw new RangeError("dimension mismatch");
  const result = a.reduce((s, x, i) => s + x * b[i], 0);
  if (!Number.isFinite(result)) throw new RangeError("dot product overflow");
  return result;
}
function unit(a: readonly number[]): number[] {
  vector(a);
  const scale = a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  if (scale === 0) throw new RangeError("zero vector has no direction");
  const scaled = a.map((x) => x / scale);
  const norm = Math.sqrt(dot(scaled, scaled));
  return scaled.map((x) => x / norm);
}
export function cosine(a: readonly number[], b: readonly number[]): number {
  return Math.max(-1, Math.min(1, dot(unit(a), unit(b))));
}
// #endregion vectors

// #region softmax
export function softmax(logits: readonly number[]): number[] {
  vector(logits);
  const max = logits.reduce((a, b) => Math.max(a, b));
  const weights = logits.map((x) => Math.exp(x - max));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((x) => x / total);
}
export function crossEntropy(
  logits: readonly number[],
  target: number,
): number {
  vector(logits);
  if (!Number.isInteger(target) || target < 0 || target >= logits.length) {
    throw new RangeError("invalid target index");
  }
  const max = logits.reduce((a, b) => Math.max(a, b));
  // Avoid log(softmax[target]), which can take log(0) after underflow.
  return (
    max -
    logits[target] +
    Math.log(logits.reduce((s, x) => s + Math.exp(x - max), 0))
  );
}
// #endregion softmax

// #region wilson
export function wilson95(successes: number, n: number): [number, number] {
  count(successes);
  count(n);
  if (n === 0 || successes > n) throw new RangeError("invalid binomial counts");
  const z = 1.959963984540054;
  const p = successes / n;
  const denominator = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denominator;
  const half =
    (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denominator;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}
// #endregion wilson

// #region sign
// Exact two-sided sign test on discordant binary paired outcomes.
// Under H0, wins ~ Binomial(wins + losses, 0.5). Ties are excluded.
export function pairedSignP(wins: number, losses: number): number {
  count(wins);
  count(losses);
  const n = wins + losses;
  if (n > 1000)
    throw new RangeError(
      "teaching implementation supports at most 1000 discordances",
    );
  if (n === 0) return 1;
  let term = 2 ** -n;
  let tail = term;
  for (let j = 1; j <= Math.min(wins, losses); j += 1) {
    term *= (n - j + 1) / j;
    tail += term;
  }
  return Math.min(1, 2 * tail);
}
// #endregion sign

// #region pass
export function passEstimates(n: number, c: number, k: number) {
  count(n);
  count(c);
  count(k);
  if (k < 1 || k > n || c > n)
    throw new RangeError("require 1 <= k <= n and 0 <= c <= n");
  let logAll = 0;
  let logNone = 0;
  for (let i = 0; i < k; i += 1) {
    if (c >= k) logAll += Math.log1p(-(n - c) / (n - i));
    if (n - c >= k) logNone += Math.log1p(-c / (n - i));
  }
  return {
    atLeastOne: n - c < k ? 1 : -Math.expm1(logNone),
    all: c < k ? 0 : Math.exp(logAll),
  };
}
// #endregion pass

// #region metrics
export function classificationMetrics(
  truth: readonly number[],
  predicted: readonly number[],
) {
  if (
    !truth.length ||
    truth.length !== predicted.length ||
    [...truth, ...predicted].some((x) => x !== 0 && x !== 1)
  ) {
    throw new RangeError("expected equal nonempty binary labels");
  }
  let tp = 0,
    fp = 0,
    fn = 0,
    tn = 0;
  truth.forEach((y, i) => {
    const p = predicted[i];
    if (y === 1 && p === 1) tp += 1;
    else if (y === 0 && p === 1) fp += 1;
    else if (y === 1) fn += 1;
    else tn += 1;
  });
  const ratio = (a: number, b: number) => (b === 0 ? null : a / b);
  return {
    tp,
    fp,
    fn,
    tn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    accuracy: (tp + tn) / truth.length,
  };
}
// #endregion metrics

// #region split
// Explicit group assignment is inspectable and identical in both languages.
export function groupSplit(
  groups: readonly string[],
  validation: readonly string[],
  test: readonly string[],
) {
  const v = new Set(validation),
    t = new Set(test),
    all = new Set(groups);
  if (
    !groups.length ||
    [...v].some((g) => t.has(g)) ||
    [...v, ...t].some((g) => !all.has(g))
  ) {
    throw new RangeError("invalid group assignments");
  }
  const result: { train: number[]; validation: number[]; test: number[] } = {
    train: [],
    validation: [],
    test: [],
  };
  groups.forEach((g, i) => {
    result[t.has(g) ? "test" : v.has(g) ? "validation" : "train"].push(i);
  });
  if (Object.values(result).some((part) => part.length === 0))
    throw new RangeError("empty partition");
  return result;
}
export function fitStandardizer(train: readonly number[]) {
  vector(train);
  const mean = train.reduce((s, x) => s + x, 0) / train.length;
  const scale = Math.sqrt(
    train.reduce((s, x) => s + (x - mean) ** 2, 0) / train.length,
  );
  if (!Number.isFinite(mean) || !Number.isFinite(scale))
    throw new RangeError("numeric overflow");
  return { mean, scale: scale === 0 ? 1 : scale };
}
export function transform(
  xs: readonly number[],
  fit: { mean: number; scale: number },
): number[] {
  vector(xs);
  if (
    !Number.isFinite(fit.mean) ||
    !Number.isFinite(fit.scale) ||
    fit.scale <= 0
  )
    throw new RangeError("invalid fit");
  return xs.map((x) => (x - fit.mean) / fit.scale);
}
// #endregion split

// #region descent
export function descent(rate: number, steps: number): number[] {
  count(steps);
  if (!Number.isFinite(rate) || rate <= 0)
    throw new RangeError("invalid learning rate");
  const weights = [0];
  for (let i = 0; i < steps; i += 1) {
    const w = weights[i];
    const next = w - rate * 2 * (w - 3); // L(w) = (w - 3)^2
    if (!Number.isFinite(next)) throw new RangeError("training diverged");
    weights.push(next);
  }
  return weights;
}
// #endregion descent

// #region logistic
function sigmoid(z: number): number {
  // Two branches keep exp() from overflowing for large |z|.
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}
function logLoss(z: number, y: number): number {
  // -log of the probability given to the true label, computed from the score z.
  return Math.max(z, 0) - y * z + Math.log1p(Math.exp(-Math.abs(z)));
}
// Batch gradient descent on the mean log loss; returns weights, bias, losses.
export function logisticFit(
  xs: readonly (readonly number[])[],
  ys: readonly number[],
  rate: number,
  steps: number,
) {
  count(steps);
  if (
    xs.length === 0 ||
    xs.length !== ys.length ||
    xs.some((row) => row.length !== xs[0].length) ||
    ys.some((y) => y !== 0 && y !== 1) ||
    !Number.isFinite(rate) ||
    rate <= 0
  ) {
    throw new RangeError("invalid training data or learning rate");
  }
  for (const row of xs) vector(row);
  const weights: number[] = new Array(xs[0].length).fill(0);
  let bias = 0;
  const losses: number[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const scores = xs.map((row) => dot(row, weights) + bias);
    losses.push(
      scores.reduce((s, z, i) => s + logLoss(z, ys[i]), 0) / ys.length,
    );
    if (step === steps) break;
    const errors = scores.map((z, i) => sigmoid(z) - ys[i]); // dLoss/dz
    for (let j = 0; j < weights.length; j += 1) {
      weights[j] -=
        (rate * errors.reduce((s, e, i) => s + e * xs[i][j], 0)) / ys.length;
    }
    bias -= (rate * errors.reduce((s, e) => s + e, 0)) / ys.length;
    if (![...weights, bias].every(Number.isFinite))
      throw new RangeError("training diverged");
  }
  return { weights, bias, losses };
}
export function predictProba(
  xs: readonly (readonly number[])[],
  fit: { weights: readonly number[]; bias: number },
): number[] {
  return xs.map((row) => sigmoid(dot(row, fit.weights) + fit.bias));
}
// #endregion logistic

export function demo(): void {
  // #region demo
  console.log("Synthetic arithmetic fixtures; not empirical model results.");
  console.log(
    `dot=${dot([1, 2], [3, 4])} cosine=${cosine([1, 0], [1, 1]).toFixed(6)}`,
  );
  console.log(
    "softmax:",
    softmax([1000, 1001, 1002])
      .map((x) => x.toFixed(6))
      .join(","),
  );
  console.log("cross entropy:", crossEntropy([1000, 1001, 1002], 2).toFixed(6));
  console.log(
    "Wilson 8/10:",
    wilson95(8, 10)
      .map((x) => x.toFixed(6))
      .join(","),
  );
  console.log("paired p (9 wins, 1 loss):", pairedSignP(9, 1).toFixed(6));
  const pass = passEstimates(10, 8, 2);
  console.log(
    `pass@2=${pass.atLeastOne.toFixed(6)} pass^2=${pass.all.toFixed(6)}`,
  );
  const m = classificationMetrics([1, 1, 1, 0, 0, 0], [1, 1, 0, 1, 0, 0]);
  const show = (x: number | null) => (x === null ? "n/a" : x.toFixed(6));
  console.log(`confusion: tp=${m.tp} fp=${m.fp} fn=${m.fn} tn=${m.tn}`);
  console.log(
    `precision=${show(m.precision)} recall=${show(m.recall)} f1=${show(m.f1)}`,
  );
  console.log(
    "split:",
    JSON.stringify(groupSplit(["a", "a", "b", "c", "d"], ["c"], ["d"])),
  );
  console.log(
    "train-only scaling:",
    transform([100], fitStandardizer([1, 3]))[0],
  );
  console.log("descent:", descent(0.25, 3).join(","));
  const fit = logisticFit(
    [[0], [1], [2], [3], [4], [5]],
    [0, 0, 1, 0, 1, 1],
    0.5,
    300,
  );
  console.log(
    "logistic loss:",
    `${fit.losses[0].toFixed(6)} -> ${fit.losses.at(-1)?.toFixed(6)}`,
  );
  console.log(
    "logistic p(y=1) at x=0 and x=5:",
    predictProba([[0], [5]], fit)
      .map((p) => p.toFixed(6))
      .join(","),
  );
  // #endregion demo
}
if (import.meta.main) demo();
