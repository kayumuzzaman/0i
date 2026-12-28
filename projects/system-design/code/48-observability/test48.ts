import assert from "node:assert/strict";
import { Histogram } from "./histogram.ts";
import { childOf, formatTraceparent, parseTraceparent, startTrace } from "./trace-context.ts";

// --- the 99th percentile from the buckets in the chapter's figure: 10,100 requests from two servers
{
  const bounds = [10, 25, 50, 100, 250, 500, 1000];
  const a = new Histogram(bounds);
  const b = new Histogram(bounds);
  // Bucket counts from the figure. Each value is placed inside its bucket; only the bucket matters to the estimate.
  const fill = (h: Histogram, upTo: number, n: number) => { for (let i = 0; i < n; i++) h.observe(upTo - 0.5); };
  fill(a, 25, 8_000); fill(a, 50, 1_900); fill(a, 100, 100);
  fill(b, 25, 38); fill(b, 50, 12); fill(b, 1000, 50);
  const both = a.merge(b);
  assert.deepEqual(both.counts, [0, 8_038, 1_912, 100, 0, 0, 50, 0]);
  const p99 = both.quantile(0.99);
  console.log(`merged: ${both.total.toLocaleString("en-US")} requests; estimated 99th percentile ${p99.toFixed(1)} ms`);
  assert.equal(both.total, 10_100);
  assert.equal(p99, 74.5);
  // Percentiles do not add: no single server's 99th percentile says this.
  console.log(`  server A alone: ${a.quantile(0.99).toFixed(1)} ms; server B alone: ${b.quantile(0.99).toFixed(1)} ms`);
  assert.equal(a.quantile(0.99), 50);
  assert.equal(b.quantile(0.99), 990);
}

// --- head sampling decided once from the trace ID, and followed downstream
{
  let kept = 0;
  for (let i = 0; i < 20_000; i++) {
    const root = startTrace(0.1);
    const child = parseTraceparent(formatTraceparent(childOf(root)))!;
    assert.equal(child.traceId, root.traceId);
    assert.equal(child.sampled, root.sampled, "every service follows the first decision");
    if (root.sampled) kept++;
  }
  // The trace IDs are random, so the count differs from run to run; at 10% of 20,000 it is 2,000 ± about 130 (three standard deviations).
  console.log(`sampling at 10%: kept ${kept.toLocaleString("en-US")} of 20,000 traces`);
  assert.ok(kept > 1_870 && kept < 2_130);
}
console.log("all checks passed");
