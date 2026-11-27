/** Synthetic worked example: these scores are authored, not model logits. */
export const TOKENS = [" tea", " coffee", " water", " juice", " moon"];
export const SCORES = [3, 2, 1, 0, -1];

export function softmax(scores: number[], temperature = 1): number[] {
  if (!scores.length || scores.some((x) => !Number.isFinite(x))) {
    throw new Error("scores must be nonempty and finite");
  }
  if (!Number.isFinite(temperature) || temperature < 0) {
    throw new Error("temperature must be finite and nonnegative");
  }
  const maximum = Math.max(...scores);
  // This example defines zero as greedy, with ties broken by original index.
  if (temperature === 0) {
    const winner = scores.indexOf(maximum);
    return scores.map((_, i) => Number(i === winner));
  }
  // Subtract before dividing: avoids overflowing large scores at small T.
  const weights = scores.map((score) =>
    Math.exp((score - maximum) / temperature),
  );
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((weight) => weight / total);
}

/** Explicit teaching order: temperature -> top-k -> renormalize -> top-p. */
export function distribution(
  scores: number[],
  temperature = 1,
  k = 0,
  p = 1,
): number[] {
  if (!Number.isSafeInteger(k) || k < 0)
    throw new Error("k must be a nonnegative integer");
  if (!Number.isFinite(p) || p <= 0 || p > 1)
    throw new Error("p must be in (0, 1]");
  const probabilities = softmax(scores, temperature);
  const ranked = probabilities
    .map((probability, index) => ({ probability, index }))
    .sort((a, b) => b.probability - a.probability || a.index - b.index);
  const candidates = k === 0 ? ranked : ranked.slice(0, k);
  const mass = candidates.reduce((sum, item) => sum + item.probability, 0);
  const kept: typeof ranked = [];
  let cumulative = 0;
  for (const item of candidates) {
    kept.push(item);
    cumulative += item.probability / mass;
    // Include the token that crosses the threshold, not just those below it.
    if (cumulative >= p) break;
  }
  const keptMass = kept.reduce((sum, item) => sum + item.probability, 0);
  const result = scores.map(() => 0);
  for (const item of kept) result[item.index] = item.probability / keptMass;
  return result;
}

export function draw(probabilities: number[], u: number): number {
  if (!Number.isFinite(u) || u < 0 || u >= 1)
    throw new Error("u must be in [0, 1)");
  if (
    !probabilities.length ||
    probabilities.some((x) => !Number.isFinite(x) || x < 0) ||
    Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-10
  ) {
    throw new Error("probabilities must sum to one");
  }
  let cumulative = 0;
  let lastPositive = 0;
  for (const [index, probability] of probabilities.entries()) {
    if (probability > 0) lastPositive = index;
    cumulative += probability;
    if (u < cumulative) return index;
  }
  return lastPositive; // Only floating-point roundoff can reach this branch.
}
