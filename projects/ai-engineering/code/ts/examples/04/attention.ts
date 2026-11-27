// One row of attention: how the last position weighs the earlier ones.
// EXAMPLE vectors, written for this chapter; a real model learns them and uses many more dimensions.
const tokens = ["The", " cat", " sat", " because", " it"];
const keys = [
  [0.1, 0.0],
  [1.0, 0.2],
  [0.2, 1.0],
  [0.0, 0.3],
  [0.6, 0.1],
];
const query = [2.0, 0.5]; // the query of the last position, " it"

// #region attend
function attend(query: number[], keys: number[][]): number[] {
  const scale = Math.sqrt(query.length);
  const scores = keys.map(
    (key) => key.reduce((sum, k, i) => sum + k * (query[i] ?? 0), 0) / scale,
  );
  const top = Math.max(...scores); // keeps exp() from overflowing
  const weights = scores.map((s) => Math.exp(s - top));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}
// #endregion attend

attend(query, keys).forEach((weight, i) => {
  const label = `'${tokens[i]}'`.padStart(12);
  console.log(
    `${label} ${weight.toFixed(3)} ${"#".repeat(Math.round(weight * 40))}`,
  );
});
