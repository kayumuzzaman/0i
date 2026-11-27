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

function shape(m: Matrix, name: string): [number, number] {
  const columns = m[0]?.length ?? 0;
  if (
    m.length === 0 ||
    columns === 0 ||
    m.some((row) => row.length !== columns || !row.every(Number.isFinite))
  ) {
    throw new Error(`${name} must be a nonempty matrix of finite numbers`);
  }
  return [m.length, columns];
}

function matmul(a: Matrix, b: Matrix): Matrix {
  return a.map((row) =>
    (b[0] ?? []).map((_, j) =>
      row.reduce((sum, v, k) => sum + v * (b[k]?.[j] ?? 0), 0),
    ),
  );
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
  const [, model] = shape(x, "x");
  const [qRows, head] = shape(wq, "wq");
  const [kRows, kHead] = shape(wk, "wk");
  const [vRows] = shape(wv, "wv");
  if (qRows !== model || kRows !== model || vRows !== model || kHead !== head) {
    throw new Error("weight shapes do not match x");
  }
  const q = matmul(x, wq);
  const k = matmul(x, wk);
  const v = matmul(x, wv);
  const scale = Math.sqrt(head);
  const weights = q.map((qi, i) => {
    const scores = k
      .slice(0, i + 1)
      .map(
        (kj) =>
          kj.reduce((sum, value, d) => sum + value * (qi[d] ?? 0), 0) / scale,
      );
    const top = Math.max(...scores);
    const exps = scores.map((s) => Math.exp(s - top));
    const total = exps.reduce((a, b) => a + b, 0);
    // The mask: positions after i get exactly zero weight.
    return q.map((_, j) => (j <= i ? (exps[j] ?? 0) / total : 0));
  });
  return { weights, output: matmul(weights, v) };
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
  if (!Number.isSafeInteger(merges) || merges < 0) {
    throw new Error("merges must be a nonnegative integer");
  }
  let words = chunks(corpus, pattern).map(utf8);
  const learned: [number, number][] = [];
  while (learned.length < merges) {
    const pairs = new Map<string, number>();
    for (const ids of words) {
      for (let i = 0; i + 1 < ids.length; i++) {
        const key = `${ids[i]},${ids[i + 1]}`;
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
    }
    let best: [number, number] | null = null;
    let bestCount = 0;
    for (const [key, n] of pairs) {
      const [a, b] = key.split(",").map(Number) as [number, number];
      if (
        n > bestCount ||
        (n === bestCount &&
          best &&
          (a < best[0] || (a === best[0] && b < best[1])))
      ) {
        best = [a, b];
        bestCount = n;
      }
    }
    if (!best || bestCount < 2) break;
    const [a, b] = best;
    const id = 256 + learned.length;
    learned.push(best);
    words = words.map((ids) => {
      const merged: number[] = [];
      for (let i = 0; i < ids.length; i++) {
        if (ids[i] === a && ids[i + 1] === b) {
          merged.push(id);
          i++;
        } else {
          merged.push(ids[i] as number);
        }
      }
      return merged;
    });
  }
  return learned;
}
