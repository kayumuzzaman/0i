// Stretch exercise 04.3: causal self-attention over plain arrays, and a tiny BPE trainer.

/** A matrix is an array of equal-length rows: shape [rows][columns]. */
export type Matrix = number[][];
export type Attention = { weights: Matrix; output: Matrix };

/** The chapter's pre-tokenizer pattern (the same one the shipped vocabulary uses). */
export const PATTERN =
  "[ ]?[A-Za-z]{1,16}|[ ]?[0-9]{1,3}|[ ]?[^\\t\\n\\v\\f\\r A-Za-z0-9]{1,8}|[\\t\\n\\v\\f\\r ]{1,16}";

/** Provided: split text into pre-tokenizer chunks (whole code points, like Python's re). */
export function chunks(text: string, pattern: string): string[] {
  return [...text.matchAll(new RegExp(pattern, "gu"))].map((m) => m[0]);
}

/** Provided: a chunk's UTF-8 bytes; a lone surrogate becomes U+FFFD. */
export function utf8(text: string): number[] {
  return [...new TextEncoder().encode(text)];
}

/**
 * Causal self-attention for one head. x is [sequence][model]; wq and wk are
 * [model][head]; wv is [model][value]. Scores are q·k / sqrt(head). Position i may only
 * attend to positions j <= i: the weight of every later position is exactly 0, and each
 * row of weights sums to 1. The output row i is the weighted sum of the value rows.
 * Throws an Error for empty, ragged, non-finite or mismatched matrices.
 */
export function causalSelfAttention(
  x: Matrix,
  wq: Matrix,
  wk: Matrix,
  wv: Matrix,
): Attention {
  // TODO: validate shapes, project Q, K and V, mask, softmax each row, mix the values.
  void [x, wq, wk, wv];
  throw new Error("Implement causalSelfAttention");
}

/**
 * Trains byte-level BPE merges on a corpus. Split the corpus into chunks with the
 * pattern, and each chunk into its UTF-8 bytes (token ids 0-255). Repeat up to `merges`
 * times: count every adjacent pair inside each chunk (a pair never spans two chunks),
 * take the most frequent pair (ties: the smallest left id, then the smallest right id),
 * stop if it occurs fewer than 2 times, and otherwise replace it, left to right and
 * without overlaps, by the new id 256 + its index.
 * Returns the merges as [left, right] pairs. Throws an Error if merges is not a
 * nonnegative safe integer.
 */
export function trainBpe(
  corpus: string,
  pattern: string,
  merges: number,
): [number, number][] {
  // TODO: count pairs, pick the best, merge it everywhere, repeat.
  void [corpus, pattern, merges];
  throw new Error("Implement trainBpe");
}
