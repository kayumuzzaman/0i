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
  // TODO: this treats every projection as hidden x hidden. Read the key and
  // value widths from kvHeads, and the MLP's from intermediate.
  const shapes: Record<string, [number, number]> = {};
  for (const name of MODULES) shapes[name] = [config.hidden, config.hidden];
  return shapes;
}

/** Trainable parameters of rank-`r` adapters on `targets` in every layer. */
export function loraTrainable(
  config: ModelConfig,
  r: number,
  targets: string[],
): number {
  // TODO: refuse a rank that is not positive and a target that is not a module.
  const shapes = linearShapes(config);
  let perLayer = 0;
  for (const t of targets) {
    const shape = shapes[t];
    if (shape) perLayer += r * (shape[0] + shape[1]);
  }
  return config.layers * perLayer;
}

/** The factor PEFT multiplies the update B A by: alpha / r, or alpha / sqrt(r). */
export function loraScale(alpha: number, _r: number, _rslora = false): number {
  // TODO
  return alpha;
}
