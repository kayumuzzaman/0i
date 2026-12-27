import assert from "node:assert/strict";
import { BloomFilter } from "./bloom.ts";
import { CountMinSketch } from "./countmin.ts";

const pct = (x: number) => (x * 100).toFixed(2) + "%";

// --- Bloom filter sized for a million keys at 1%, filled to its size and to twice its size
for (const filled of [1_000_000, 2_000_000]) {
  const f = new BloomFilter(1_000_000, 0.01);
  for (let i = 0; i < filled; i++) f.add(String(i));
  let missed = 0;
  for (let i = 0; i < filled; i++) if (!f.mightContain(String(i))) missed++;
  let yes = 0;
  for (let i = 0; i < 500_000; i++) if (f.mightContain(String(10_000_000 + i))) yes++;
  console.log(`bloom: ${f.size.toLocaleString("en-US")} bits, ${f.hashes} hashes; filled with ${filled.toLocaleString("en-US")}: ${pct(yes / 500_000)} of 500,000 keys never added said "maybe", ${missed} real keys missed`);
  assert.equal(missed, 0);
  if (filled === 1_000_000) assert.ok(yes / 500_000 > 0.009 && yes / 500_000 < 0.011);
  else assert.ok(yes / 500_000 > 0.15 && yes / 500_000 < 0.165);
}

// --- the same filter without the mixing step, on keys user-0, user-1, ...: the rate is too good, a sign of bias
{
  const fnv = (text: string, seed: number) => {
    let h = (0x811c9dc5 ^ seed) >>> 0;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  };
  const n = 1_000_000;
  const size = Math.ceil(-n * Math.log(0.01) / (Math.LN2 * Math.LN2));
  const k = Math.max(1, Math.round((size / n) * Math.LN2));
  const bits = new Uint8Array(Math.ceil(size / 8));
  const positions = (s: string) => { const h1 = fnv(s, 0), h2 = (fnv(s, 0x9e3779b9) | 1) >>> 0; return Array.from({ length: k }, (_, i) => (h1 + i * h2) % size); };
  for (let i = 0; i < n; i++) for (const p of positions(`user-${i}`)) bits[p >> 3] |= 1 << (p & 7);
  let yes = 0;
  for (let i = 0; i < 500_000; i++) if (positions(`user-${10_000_000 + i}`).every((p) => (bits[p >> 3]! & (1 << (p & 7))) !== 0)) yes++;
  console.log(`bloom without the mixing step, keys user-i: ${pct(yes / 500_000)} where 1% was predicted`);
  assert.ok(yes / 500_000 < 0.007);
}

// --- count-min sketch, width 2719 and depth 5 (e/width ≈ 0.1% of the total), on a skewed stream of a million views
{
  let a = 32;                                      // a small seeded generator (mulberry32), so every run is the same
  const random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const photos = 1_000_000;
  const cdf = new Float64Array(photos);            // Zipf popularity with exponent 1.1: photo r has weight 1 / r^1.1
  let total = 0;
  for (let r = 0; r < photos; r++) { total += 1 / Math.pow(r + 1, 1.1); cdf[r] = total; }
  const real = new Map<number, number>();
  const sketch = new CountMinSketch(2719, 5);
  for (let v = 0; v < 1_000_000; v++) {
    const x = random() * total;
    let lo = 0, hi = photos - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m]! < x) lo = m + 1; else hi = m; }
    real.set(lo, (real.get(lo) ?? 0) + 1);
    sketch.add(`photo-${lo}`);
  }
  const [topId, topCount] = [...real].sort((p, q) => q[1] - p[1])[0]!;
  const topEstimate = sketch.estimate(`photo-${topId}`);
  const once = [...real].filter(([, c]) => c === 1).map(([id]) => sketch.estimate(`photo-${id}`));
  const onceMean = once.reduce((s, e) => s + e, 0) / once.length;
  let worst = 0;
  for (const [id, c] of real) {
    const e = sketch.estimate(`photo-${id}`);
    assert.ok(e >= c, "never below the true count");
    worst = Math.max(worst, e - c);
  }
  console.log(`count-min: ${real.size.toLocaleString("en-US")} photos seen; the most viewed had ${topCount.toLocaleString("en-US")} views and an estimate of ${topEstimate.toLocaleString("en-US")} (${pct((topEstimate - topCount) / topCount)} high)`);
  console.log(`  ${once.length.toLocaleString("en-US")} photos viewed once had estimates of ${onceMean.toFixed(0)} on average; the largest overestimate of any photo was ${worst}`);
  assert.ok(worst <= 1_000, "within e/width of the total");
  assert.ok(onceMean > 20);
}
console.log("all checks passed");
