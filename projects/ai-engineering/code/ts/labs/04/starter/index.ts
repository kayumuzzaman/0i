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
  // TODO: build a rank lookup, then merge the lowest-ranked pair until none is left.
  void [ids, merges];
  throw new Error("Implement encodeChunk");
}

/**
 * Checkpoint 2. The number of tokens in text: split it into chunks with vocab.pattern,
 * encode each chunk's UTF-8 bytes with encodeChunk, and add up the lengths. Empty text has
 * 0 tokens. Throw a TypeError when text is not a string.
 */
export function countTokens(text: string, vocab: Vocab): number {
  // TODO: chunks -> utf8 -> encodeChunk -> sum of lengths. Cache repeated chunks.
  void [text, vocab];
  throw new Error("Implement countTokens");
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
  // TODO: validate, then price input and output tokens separately.
  void [tokensIn, tokensOut, price];
  throw new Error("Implement estimateCost");
}
