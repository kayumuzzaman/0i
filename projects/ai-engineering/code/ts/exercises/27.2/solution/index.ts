/**
 * Exercise 27.2: count what a LoRA adapter trains.
 *
 * A LoRA pair on a linear layer that maps `in` features to `out` features
 * adds two matrices, A (r x in) and B (out x r): `r * (in + out)` trainable
 * numbers. The hard part is the shapes. With grouped-query attention the key
 * and value projections are narrower than the query projection, and the
 * MLP's projections are wider than the hidden size.
 *
 * `config` holds `layers`, `hidden`, `heads`, `kvHeads` and `intermediate`,
 * the same numbers as a Hugging Face `config.json` (`num_hidden_layers`,
 * `hidden_size`, `num_attention_heads`, `num_key_value_heads`,
 * `intermediate_size`).
 */

export interface ModelConfig {
  layers: number;
  hidden: number;
  heads: number;
  kvHeads: number;
  intermediate: number;
}

export const MODULES = [
  "q_proj",
  "k_proj",
  "v_proj",
  "o_proj",
  "gate_proj",
  "up_proj",
  "down_proj",
] as const;

/** [in, out] of each linear layer of one decoder layer. */
export function linearShapes(
  config: ModelConfig,
): Record<string, [number, number]> {
  const headDim = config.hidden / config.heads;
  const kv = config.kvHeads * headDim;
  const { hidden, intermediate: mlp } = config;
  return {
    q_proj: [hidden, hidden],
    k_proj: [hidden, kv],
    v_proj: [hidden, kv],
    o_proj: [hidden, hidden],
    gate_proj: [hidden, mlp],
    up_proj: [hidden, mlp],
    down_proj: [mlp, hidden],
  };
}

/** Trainable parameters of rank-`r` adapters on `targets` in every layer. */
export function loraTrainable(
  config: ModelConfig,
  r: number,
  targets: string[],
): number {
  if (r <= 0) throw new Error("the rank must be positive");
  const shapes = linearShapes(config);
  const unknown = targets.filter((t) => !(t in shapes));
  if (unknown.length > 0) {
    throw new Error(`unknown target modules: ${unknown.join(", ")}`);
  }
  let perLayer = 0;
  for (const t of targets) {
    const [i, o] = shapes[t]!;
    perLayer += r * (i + o);
  }
  return config.layers * perLayer;
}

/** The factor PEFT multiplies the update B A by: alpha / r, or alpha / sqrt(r). */
export function loraScale(alpha: number, r: number, rslora = false): number {
  if (r <= 0) throw new Error("the rank must be positive");
  return rslora ? alpha / Math.sqrt(r) : alpha / r;
}
