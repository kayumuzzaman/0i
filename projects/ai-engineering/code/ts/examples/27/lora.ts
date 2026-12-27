/**
 * Chapter 27's LoRA example: the arithmetic of an adapter, on a real model's shapes.
 *
 * The shapes are those of `Qwen/Qwen2.5-0.5B-Instruct`, read from its
 * `config.json` (checked 27 December 2026): 24 layers, a hidden size of 896,
 * 14 query heads and 2 key/value heads of 64 dimensions each, an MLP of 4,864,
 * a vocabulary of 151,936, biases on the query, key and value projections,
 * and the input embedding tied to the output layer. Nothing is downloaded and
 * nothing is trained: the example counts.
 *
 * It prints the parameter count, the trainable parameters of an adapter for
 * three ranks and two choices of target modules, the memory for weights,
 * gradients and optimiser state (no activations), the scale on the adapter's
 * update, and a check on small matrices that a zero-initialised adapter
 * changes nothing and that a merged adapter gives the same output.
 *
 * Run it with `pnpm exec tsx examples/27/lora.ts`. The output is recorded in
 * `lora.txt`, and the Python twin prints the same lines.
 */

type Config = {
  layers: number;
  hidden: number;
  heads: number;
  kvHeads: number;
  intermediate: number;
  vocab: number;
};

// #region config
const CONFIG: Config = {
  layers: 24,
  hidden: 896,
  heads: 14,
  kvHeads: 2,
  intermediate: 4864,
  vocab: 151936,
};

/** [in, out] of every linear layer in one decoder layer. */
function linearShapes(c: Config): Record<string, [number, number]> {
  const headDim = c.hidden / c.heads;
  const kv = c.kvHeads * headDim;
  return {
    q_proj: [c.hidden, c.hidden],
    k_proj: [c.hidden, kv],
    v_proj: [c.hidden, kv],
    o_proj: [c.hidden, c.hidden],
    gate_proj: [c.hidden, c.intermediate],
    up_proj: [c.hidden, c.intermediate],
    down_proj: [c.intermediate, c.hidden],
  };
}
// #endregion config

function totalParams(c: Config): [number, number] {
  const shapes = linearShapes(c);
  let perLayer = 0;
  for (const [i, o] of Object.values(shapes)) perLayer += i * o;
  // q, k, v biases
  perLayer += shapes.q_proj![1] + shapes.k_proj![1] + shapes.v_proj![1];
  perLayer += 2 * c.hidden; // two RMSNorm weights
  const body = c.layers * perLayer + c.hidden; // and the final norm
  const embedding = c.vocab * c.hidden; // tied: the output layer reuses it
  return [body + embedding, body];
}

// #region lora
/** A LoRA pair on a layer of shape [in, out] adds A (r x in) and B (out x r). */
function loraParams(c: Config, r: number, targets: string[]): number {
  const shapes = linearShapes(c);
  let n = 0;
  for (const t of targets) {
    const [i, o] = shapes[t]!;
    n += r * (i + o);
  }
  return c.layers * n;
}
// #endregion lora

const ATTENTION = ["q_proj", "k_proj", "v_proj", "o_proj"];
const ALL_LINEAR = [...ATTENTION, "gate_proj", "up_proj", "down_proj"];
const GB = 1e9;

const comma = (n: number) => n.toLocaleString("en-US");
const fmt = (v: number[]) => `[${v.map((x) => x.toFixed(4)).join(", ")}]`;

function matvec(m: number[][], v: number[]): number[] {
  return m.map((row) => row.reduce((s, a, i) => s + a * v[i]!, 0));
}

function matmul(a: number[][], b: number[][]): number[][] {
  return a.map((row) =>
    b[0]!.map((_, j) => row.reduce((s, x, k) => s + x * b[k]![j]!, 0)),
  );
}

function main(): void {
  const [total, body] = totalParams(CONFIG);
  console.log("Qwen2.5-0.5B-Instruct, counted from its config");
  console.log(
    `  parameters: ${comma(total)} (${(total / 1e9).toFixed(2)}B); without the embedding: ${comma(body)} (${(body / 1e9).toFixed(2)}B)`,
  );
  console.log();

  console.log("Trainable parameters of a LoRA adapter");
  console.log(
    `  ${"rank".padStart(4)}  ${"targets".padEnd(20)} ${"trained".padStart(12)} ${"share".padStart(7)}`,
  );
  for (const r of [8, 16, 64]) {
    for (const [name, targets] of [
      ["attention (q,k,v,o)", ATTENTION],
      ["all linear layers", ALL_LINEAR],
    ] as const) {
      const n = loraParams(CONFIG, r, [...targets]);
      console.log(
        `  ${String(r).padStart(4)}  ${name.padEnd(20)} ${comma(n).padStart(12)} ${((100 * n) / total).toFixed(2).padStart(6)}%`,
      );
    }
  }
  console.log();

  // #region memory
  const adapter = loraParams(CONFIG, 16, ALL_LINEAR);
  // Full fine-tuning with AdamW in mixed precision: a bf16 weight and gradient
  // (2 + 2 bytes), an fp32 master copy (4) and two fp32 moments (4 + 4).
  const full = total * 16;
  // LoRA: the frozen base in bf16 (2 bytes), the adapter with all 16 bytes.
  const lora = total * 2 + adapter * 16;
  // QLoRA: bitsandbytes stores only the linear layers' weights in NF4 with
  // double quantisation, 4 + 0.127 bits a weight (the QLoRA paper's figure);
  // the embedding, the norms and the biases stay in bf16.
  let linear = 0;
  for (const [i, o] of Object.values(linearShapes(CONFIG))) linear += i * o;
  linear *= CONFIG.layers;
  const qlora = (linear * 4.127) / 8 + (total - linear) * 2 + adapter * 16;
  const gb = (bytes: number) => (bytes / GB).toFixed(2).padStart(6);
  console.log(
    "Memory for weights, gradients and optimiser state (no activations)",
  );
  console.log(`  full fine-tuning, AdamW, mixed precision: ${gb(full)} GB`);
  console.log(`  LoRA r=16 on all linear layers, bf16 base: ${gb(lora)} GB`);
  console.log(`  QLoRA r=16, NF4 base:                      ${gb(qlora)} GB`);
  // #endregion memory
  console.log();

  // #region scale
  const r = 16;
  const alpha = 32;
  console.log("The scale on the adapter's update");
  console.log(
    `  r=${r}, lora_alpha=${alpha}: alpha / r = ${(alpha / r).toFixed(2)}; with rsLoRA, alpha / sqrt(r) = ${(alpha / Math.sqrt(r)).toFixed(2)}`,
  );
  console.log(
    `  doubling r to ${2 * r} with the same alpha halves the scale to ${(alpha / (2 * r)).toFixed(2)}`,
  );
  // #endregion scale
  console.log();

  // #region merge
  const w = [
    [0.5, -1.0, 0.25],
    [1.5, 0.0, -0.5],
    [0.0, 2.0, 1.0],
    [-1.0, 0.5, 0.75],
  ]; // out 4 x in 3
  const a = [
    [0.1, 0.2, -0.3],
    [0.4, -0.1, 0.2],
  ]; // r 2 x in 3
  const x = [1.0, -2.0, 0.5];
  const scale = 2.0;
  const zeroB = Array.from({ length: 4 }, () => [0.0, 0.0]);

  const withAdapter = (b: number[][]) => {
    const delta = matvec(b, matvec(a, x));
    return matvec(w, x).map((y, i) => y + scale * delta[i]!);
  };

  console.log("Merging, checked on a 4 x 3 weight with a rank-2 adapter");
  console.log(`  base output:                ${fmt(matvec(w, x))}`);
  console.log(`  with B = 0, as initialised: ${fmt(withAdapter(zeroB))}`);
  const b = [
    [0.3, -0.2],
    [0.0, 0.5],
    [0.1, 0.1],
    [-0.4, 0.2],
  ]; // B after some training
  const side = withAdapter(b);
  const ba = matmul(b, a);
  const mergedW = w.map((row, i) => row.map((v, j) => v + scale * ba[i]![j]!));
  const merged = matvec(mergedW, x);
  console.log(`  adapter beside the weight:  ${fmt(side)}`);
  console.log(`  merged into the weight:     ${fmt(merged)}`);
  const same = side.every((p, i) => Math.abs(p - merged[i]!) < 1e-12);
  console.log(`  the same to 12 decimal places: ${same ? "yes" : "no"}`);
  // #endregion merge
}

main();
