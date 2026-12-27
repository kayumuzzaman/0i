/**
 * Chapter 34: percentiles, a latency budget and a capacity estimate.
 *
 * The latencies are EXAMPLE data drawn from a seeded generator (mulberry32, the same
 * in both languages), not measurements of any provider. The budget's model speeds are
 * assumptions written down as such. Prints the same lines as latency.py.
 */

// #region percentiles
/** A small seeded generator, so both language tracks draw the same numbers. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Nearest-rank percentile: the smallest value with at least p% of samples at or below it. */
export function percentile(sorted: number[], p: number): number {
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)];
}

export function sampleLatencies(n: number, seed: number): number[] {
  const rand = mulberry32(seed);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const slow = rand() < 0.08; // a request that waited in the provider's queue
    out.push(
      slow ? 1500 + Math.floor(3500 * rand()) : 350 + Math.floor(450 * rand()),
    );
  }
  return out;
}

export function percentileDemo(): string[] {
  const xs = sampleLatencies(1000, 34).sort((a, b) => a - b);
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return [
    `1000 requests: mean ${mean.toFixed(0)} ms, p50 ${percentile(xs, 50)} ms, p95 ${percentile(xs, 95)} ms, p99 ${percentile(xs, 99)} ms, max ${xs[xs.length - 1]} ms`,
    `requests slower than 1500 ms: ${xs.filter((x) => x > 1500).length}`,
  ];
}
// #endregion percentiles

// #region budget
export interface Stage {
  name: string;
  ms: number;
}

export function budgetDemo(): string[] {
  // p95 of each stage before the first token (EXAMPLE numbers for Lore).
  const beforeFirstToken: Stage[] = [
    { name: "gateway and auth", ms: 30 },
    { name: "retrieval", ms: 120 },
    { name: "rerank", ms: 90 },
    { name: "prompt build", ms: 10 },
    { name: "model time to first token", ms: 900 }, // assumed, not measured
  ];
  const ttft = beforeFirstToken.reduce((s, x) => s + x.ms, 0);
  const out = beforeFirstToken.map(
    (s) => `  ${s.name.padEnd(27)} ${String(s.ms).padStart(5)} ms`,
  );
  out.push(
    `  ${"time to first token".padEnd(27)} ${String(ttft).padStart(5)} ms  (budget 1500: ${ttft <= 1500 ? "ok" : "over"})`,
  );
  for (const [label, tokens, perSecond] of [
    ["350 tokens at 60 tokens/s", 350, 60],
    ["250 tokens at 60 tokens/s", 250, 60],
    ["350 tokens at 150 tokens/s", 350, 150],
  ] as const) {
    const total = ttft + Math.round((1000 * tokens) / perSecond);
    out.push(
      `  full answer, ${label.padEnd(26)} ${String(total).padStart(5)} ms  (budget 6000: ${total <= 6000 ? "ok" : "over"})`,
    );
  }
  return out;
}
// #endregion budget

// #region capacity
export function capacityDemo(): string[] {
  const perSecond = 5; // peak requests a second (EXAMPLE)
  const meanSeconds = 3.0; // mean time a request is in flight
  const inputTokens = 6_500;
  const outputTokens = 350;
  const concurrency = perSecond * meanSeconds; // Little's law: L = lambda x W
  const perMinute = perSecond * 60;
  return [
    `in flight at peak (Little's law): ${perSecond}/s x ${meanSeconds.toFixed(1)} s = ${concurrency.toFixed(0)} requests`,
    `input tokens a minute:  ${(perMinute * inputTokens).toLocaleString("en-US")}`,
    `output tokens a minute: ${(perMinute * outputTokens).toLocaleString("en-US")}`,
  ];
}
// #endregion capacity

const SECTIONS: Record<string, [string, () => string[]]> = {
  percentiles: ["Why the mean hides the tail", percentileDemo],
  budget: ["A latency budget for one Lore answer", budgetDemo],
  capacity: ["Capacity at peak", capacityDemo],
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(SECTIONS);
  wanted.forEach((key, i) => {
    const [title, demo] = SECTIONS[key];
    console.log(`${i ? "\n" : ""}== ${title} ==`);
    for (const line of demo()) console.log(line);
  });
}
