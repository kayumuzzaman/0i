// Lab 04: count tokens with the chapter's teaching tokenizer, then estimate cost.
export type Vocab = { pattern: string; merges: [number, number][] };
export type Price = { inputPerMTok: number; outputPerMTok: number };

/** Provided: split text into pre-tokenizer chunks (whole code points, like Python's re). */
export function chunks(text: string, pattern: string): string[] {
  return [...text.matchAll(new RegExp(pattern, "gu"))].map((m) => m[0]);
}

/** Provided: a chunk's UTF-8 bytes; a lone surrogate becomes U+FFFD. */
export function utf8(text: string): number[] {
  return [...new TextEncoder().encode(text)];
}

/**
 * Checkpoint 1. Applies BPE merges to one chunk's ids. Merge number r turns the pair
 * merges[r] into the token id 256 + r. Repeatedly find the adjacent pair with the lowest
 * rank r, replace every occurrence of it, left to right without overlaps, and stop when no
 * adjacent pair is in the merge list. Do not change the input array.
 */
export function encodeChunk(
  ids: number[],
  merges: [number, number][],
): number[] {
  const ranks = new Map(merges.map(([a, b], r) => [`${a},${b}`, r]));
  let current = [...ids];
  while (current.length > 1) {
    let rank = Number.POSITIVE_INFINITY;
    for (let i = 0; i + 1 < current.length; i++) {
      rank = Math.min(
        rank,
        ranks.get(`${current[i]},${current[i + 1]}`) ?? rank,
      );
    }
    if (rank === Number.POSITIVE_INFINITY) break;
    const merged: number[] = [];
    for (let i = 0; i < current.length; i++) {
      if (
        i + 1 < current.length &&
        ranks.get(`${current[i]},${current[i + 1]}`) === rank
      ) {
        merged.push(256 + rank);
        i++;
      } else {
        merged.push(current[i] as number);
      }
    }
    current = merged;
  }
  return current;
}

/**
 * Checkpoint 2. The number of tokens in text: split it into chunks with vocab.pattern,
 * encode each chunk's UTF-8 bytes with encodeChunk, and add up the lengths. Empty text has
 * 0 tokens. Throw a TypeError when text is not a string.
 */
export function countTokens(text: string, vocab: Vocab): number {
  if (typeof text !== "string") throw new TypeError("text must be a string");
  const cache = new Map<string, number>();
  let total = 0;
  for (const chunk of chunks(text, vocab.pattern)) {
    let n = cache.get(chunk);
    if (n === undefined) {
      n = encodeChunk(utf8(chunk), vocab.merges).length;
      cache.set(chunk, n);
    }
    total += n;
  }
  return total;
}

/**
 * Checkpoint 3. The cost in US dollars of one request, with prices per million tokens.
 * Throw an Error when a token count is not a nonnegative safe integer, or a price is
 * negative or not finite.
 */
export function estimateCost(
  tokensIn: number,
  tokensOut: number,
  price: Price,
): number {
  for (const n of [tokensIn, tokensOut]) {
    if (!Number.isSafeInteger(n) || n < 0) {
      throw new Error("token counts must be nonnegative integers");
    }
  }
  for (const p of [price.inputPerMTok, price.outputPerMTok]) {
    if (!Number.isFinite(p) || p < 0) {
      throw new Error("prices must be finite and nonnegative");
    }
  }
  return (
    (tokensIn * price.inputPerMTok + tokensOut * price.outputPerMTok) /
    1_000_000
  );
}
