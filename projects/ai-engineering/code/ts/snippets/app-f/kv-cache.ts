// Appendix F interview drill: one KV-cache decode step. The region below is the
// snippet shown in the book; the export line is not shown and only makes it a
// standalone, testable file.
// #region kv-cache
type KvCache = { k: number[][]; v: number[][] };
function decodeStep(
  q: number[],
  k: number[],
  v: number[],
  cache: KvCache,
): number[] {
  cache.k.push(k);
  cache.v.push(v);
  const scale = Math.sqrt(q.length);
  const scores = cache.k.map(
    (key) => key.reduce((s, x, i) => s + x * q[i], 0) / scale,
  );
  const max = Math.max(...scores);
  const weights = scores.map((s) => Math.exp(s - max));
  const total = weights.reduce((a, b) => a + b, 0);
  return cache.v[0].map(
    (_, d) => weights.reduce((sum, w, i) => sum + w * cache.v[i][d], 0) / total,
  );
}

// #endregion kv-cache

export type { KvCache };
export { decodeStep };
