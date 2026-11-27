/**
 * What a cached prefix saves, at Claude Sonnet 5.5's documented rates (US dollars per
 * million input tokens, checked 19 Nov 2026): base 2.00, 5-minute write 1.25 x base,
 * read 0.05 x base. Token counts are EXAMPLE values; output tokens are left out.
 */
const BASE = 2.0;
const WRITE = 1.25 * BASE;
const READ = 0.05 * BASE;

// #region cost
type Usage = { read: number; written: number; uncached: number };

function inputCost({ read, written, uncached }: Usage): number {
  return (read * READ + written * WRITE + uncached * BASE) / 1_000_000;
}
// #endregion cost

const prefix = 8500; // tools, system prompt, a document and earlier turns
const question = 60; // the new question, after the last cache breakpoint
const rows: [string, Usage][] = [
  ["no caching", { read: 0, written: 0, uncached: prefix + question }],
  ["first request (write)", { read: 0, written: prefix, uncached: question }],
  ["next request (hit)", { read: prefix, written: 0, uncached: question }],
];
for (const [label, usage] of rows) {
  const per1000 = (inputCost(usage) * 1000).toFixed(2);
  console.log(
    `${label.padEnd(22)} read ${String(usage.read).padStart(4)}  written ${String(usage.written).padStart(4)}  uncached ${String(usage.uncached).padStart(4)}  $${per1000} per 1,000 requests`,
  );
}
