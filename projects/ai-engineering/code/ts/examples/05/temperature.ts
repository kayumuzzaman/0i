// EXAMPLE scores, written for this chapter; they are not a real model's output.
const tokens = ["tea", "coffee", "water", "juice", "moon"];
const scores = [3, 2, 1, 0, -1];

// #region softmax
function softmax(scores: number[], temperature: number): number[] {
  // Subtracting the top score first keeps exp() from overflowing.
  const top = Math.max(...scores);
  const weights = scores.map((s) => Math.exp((s - top) / temperature));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}
// #endregion softmax

for (const t of [0.2, 0.5, 1, 2]) {
  const row = softmax(scores, t).map((p, i) => `${tokens[i]} ${p.toFixed(3)}`);
  console.log(`T=${t}`.padEnd(6) + row.join("  "));
}
