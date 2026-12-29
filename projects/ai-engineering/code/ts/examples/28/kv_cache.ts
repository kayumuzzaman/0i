/**
 * Chapter 28's KV-cache example: how much memory a conversation holds, and who it crowds out.
 *
 * A decoder keeps, for every token it has seen, one key and one value vector
 * per layer and per key/value head. That is the KV cache, and its size per
 * token is
 *
 *     2 (K and V) x layers x kv_heads x head_dim x bytes per number
 *
 * The shapes are those of two real models, from their `config.json` files
 * (checked 27 December 2026): Qwen2.5-0.5B-Instruct (24 layers, 2 key/value
 * heads of 64) and Qwen2.5-7B-Instruct (28 layers, 4 key/value heads of 128,
 * 7.61B parameters). The request lengths and the 24 GB GPU are EXAMPLE
 * values, and no GPU is used: the example counts bytes.
 *
 * Run it with `pnpm exec tsx examples/28/kv_cache.ts`. The output is recorded
 * in `kv_cache.txt`, and the Python twin prints the same lines.
 */

const GB = 1e9;

// #region bytes
function kvBytesPerToken(
  layers: number,
  kvHeads: number,
  headDim: number,
  bytesPerNumber: number,
): number {
  return 2 * layers * kvHeads * headDim * bytesPerNumber;
}
// #endregion bytes

const comma = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 0 });

function main(): void {
  const small = kvBytesPerToken(24, 2, 64, 2);
  const big = kvBytesPerToken(28, 4, 128, 2);
  const noGqa = kvBytesPerToken(28, 28, 128, 2);
  console.log("KV cache per token, bf16 (2 bytes a number)");
  console.log(
    `  Qwen2.5-0.5B (24 layers, 2 KV heads of 64):  ${comma(small).padStart(9)} bytes`,
  );
  console.log(
    `  Qwen2.5-7B   (28 layers, 4 KV heads of 128): ${comma(big).padStart(9)} bytes`,
  );
  console.log(
    `  the 7B shape with 28 KV heads, no GQA:       ${comma(noGqa).padStart(9)} bytes (${(noGqa / big).toFixed(0)}x)`,
  );
  console.log();

  console.log("One 32,768-token conversation on the 7B model");
  console.log(
    `  ${((big * 32768) / GB).toFixed(2)} GB of cache, against ${((7.61e9 * 2) / GB).toFixed(2)} GB of bf16 weights`,
  );
  console.log();

  // #region budget
  const gpu = 24e9;
  const weights = 7.61e9 * 2;
  const reserve = 0.1 * gpu; // left free for activations and the runtime (EXAMPLE)
  const budget = gpu - weights - reserve;
  console.log("A 24 GB GPU serving the 7B model in bf16 (EXAMPLE budget)");
  console.log(
    `  weights ${(weights / GB).toFixed(2)} GB, kept free ${(reserve / GB).toFixed(2)} GB, left for the cache ${(budget / GB).toFixed(2)} GB`,
  );
  for (const [label, perNumber] of [
    ["bf16 cache", 2],
    ["fp8 cache", 1],
  ] as const) {
    const tokens = budget / kvBytesPerToken(28, 4, 128, perNumber);
    console.log(
      `  ${label}: ${comma(tokens)} tokens, ${Math.floor(tokens / 4096)} conversations of 4,096 tokens at once`,
    );
  }
  // #endregion budget
  console.log();

  // #region paging
  const lengths = [310, 1200, 4096, 95, 2500, 700, 1830, 40]; // EXAMPLE request lengths
  const maxLen = 4096;
  const block = 16;
  const reserved = lengths.length * maxLen;
  const paged = lengths.reduce((s, n) => s + Math.ceil(n / block) * block, 0);
  const used = lengths.reduce((s, n) => s + n, 0);
  console.log(`Eight requests, ${comma(used)} tokens in all, on the 7B model`);
  for (const [label, slots] of [
    [`reserve ${comma(maxLen)} tokens each`, reserved],
    [`pages of ${block} tokens on demand`, paged],
  ] as const) {
    console.log(
      `  ${`${label}:`.padEnd(31)} ${comma(slots).padStart(6)} token slots, ${((slots * big) / GB).toFixed(3)} GB, ${((100 * (slots - used)) / slots).toFixed(1)}% unused`,
    );
  }
  // #endregion paging
}

main();
