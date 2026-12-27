/**
 * Chapter 28's quantisation example: round a weight matrix to 8 and 4 bits, and measure the damage.
 *
 * Quantisation stores each weight as a small integer and one shared scale per
 * group of weights: `w ~ scale * q`. This example does it by hand on a
 * 256 x 256 matrix and measures, for six schemes, the memory and two errors:
 * how far the weights moved, and how far the layer's output `W x` moved for a
 * fixed input. Nothing here needs a GPU; it is the arithmetic every quantiser
 * starts from (round to nearest, symmetric, absmax scale). GPTQ and AWQ add
 * cleverer ways of choosing the rounding and the scales on top of it.
 *
 * The matrix is EXAMPLE data: a seeded pseudo-random matrix with values near
 * 0, plus one input column whose weights are 25 times larger, standing in for
 * the few large weights a real model has. It is not a real model's weight.
 *
 * Run it with `pnpm exec tsx examples/28/quantise.ts`. The output is recorded
 * in `quantise.txt`, and the Python twin prints the same lines.
 */

const N = 256;
const OUTLIER_COLUMN = 7;

/** A 32-bit linear congruential generator; the same numbers in both tracks. */
function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function makeMatrix(): [number[][], number[]] {
  const rnd = lcg(2026);
  // mean 0, standard deviation 0.02
  const normalish = () =>
    ((rnd() + rnd() + rnd() + rnd() - 2.0) * 0.02) / Math.sqrt(4 / 12);
  const w: number[][] = [];
  for (let r = 0; r < N; r++) {
    const row: number[] = [];
    for (let c = 0; c < N; c++) row.push(normalish());
    w.push(row);
  }
  for (const row of w) row[OUTLIER_COLUMN] = row[OUTLIER_COLUMN]! * 25.0;
  const x: number[] = [];
  for (let i = 0; i < N; i++) x.push(normalish() * 50);
  return [w, x];
}

const roundHalfAway = (v: number) =>
  Math.sign(v) * Math.floor(Math.abs(v) + 0.5);

// #region quantise
/**
 * Symmetric absmax quantisation in groups of `group` weights along each row.
 *
 * `group = N` is one scale per row (per output channel); `group = N * N` is
 * one scale for the whole matrix. Returns the de-quantised weights.
 */
function quantise(w: number[][], bits: number, group: number): number[][] {
  const qmax = 2 ** (bits - 1) - 1; // 127 for int8, 7 for int4
  const flat = w.flat();
  const out = new Array<number>(flat.length).fill(0);
  for (let start = 0; start < flat.length; start += group) {
    const chunk = flat.slice(start, start + group);
    let absmax = 0;
    for (const v of chunk) absmax = Math.max(absmax, Math.abs(v));
    const scale = absmax / qmax;
    chunk.forEach((v, i) => {
      const q = Math.max(-qmax, Math.min(qmax, roundHalfAway(v / scale)));
      out[start + i] = q * scale;
    });
  }
  return Array.from({ length: N }, (_, r) => out.slice(r * N, (r + 1) * N));
}
// #endregion quantise

function matvec(w: number[][], x: number[]): number[] {
  return w.map((row) => {
    let s = 0;
    for (let i = 0; i < row.length; i++) s += row[i]! * x[i]!;
    return s;
  });
}

function norm(v: number[]): number {
  let s = 0;
  for (const a of v) s += a * a;
  return Math.sqrt(s);
}

const comma = (n: number) => n.toLocaleString("en-US");

function main(): void {
  const [w, x] = makeMatrix();
  const y = matvec(w, x);
  const flat = w.flat();
  let sumAbs = 0;
  let largest = 0;
  for (const v of flat) {
    sumAbs += Math.abs(v);
    largest = Math.max(largest, Math.abs(v));
  }
  const meanAbs = sumAbs / flat.length;

  console.log(
    `A ${N} x ${N} weight matrix (EXAMPLE values), one large input column`,
  );
  console.log(
    `  mean |w| = ${meanAbs.toFixed(5)}, largest |w| = ${largest.toFixed(5)}`,
  );
  console.log();
  console.log(
    `  ${"scheme".padEnd(37)} ${"bytes".padStart(7)} ${"mean |w - wq| / mean |w|".padStart(25)} ${"|y - yq| / |y|".padStart(15)}`,
  );
  console.log(
    `  ${"bf16 (the starting point)".padEnd(37)} ${comma(N * N * 2).padStart(7)} ${"-".padStart(25)} ${"-".padStart(15)}`,
  );
  // #region schemes
  const schemes: [string, number, number][] = [
    ["int8, one scale for the matrix", 8, N * N],
    ["int8, one scale per row", 8, N],
    ["int4, one scale for the matrix", 4, N * N],
    ["int4, one scale per row", 4, N],
    ["int4, one scale per 32 weights", 4, 32],
    ["int4 per 32, large column unquantised", 4, 32],
  ];
  for (const [name, bits, group] of schemes) {
    const keep = name.includes("large column");
    // Mixed precision: take the large column out before the scales are
    // chosen, quantise the rest, and store that column unquantised (counted at 2 bytes a weight).
    const source = w.map((row) =>
      row.map((v, c) => (keep && c === OUTLIER_COLUMN ? 0.0 : v)),
    );
    const wq = quantise(source, bits, group);
    const scales = (N * N) / group;
    let size = (N * N * bits) / 8 + scales * 2; // the integers, and a 16-bit scale each
    if (keep) {
      for (let r = 0; r < N; r++)
        wq[r]![OUTLIER_COLUMN] = w[r]![OUTLIER_COLUMN]!;
      size += N * 2;
    }
    const wqFlat = wq.flat();
    let err = 0;
    for (let i = 0; i < flat.length; i++)
      err += Math.abs(flat[i]! - wqFlat[i]!);
    err /= flat.length;
    const yq = matvec(wq, x);
    const outErr = norm(y.map((a, i) => a - yq[i]!)) / norm(y);
    console.log(
      `  ${name.padEnd(37)} ${comma(size).padStart(7)} ${(err / meanAbs).toFixed(4).padStart(25)} ${outErr.toFixed(4).padStart(15)}`,
    );
  }
  // #endregion schemes
}

main();
