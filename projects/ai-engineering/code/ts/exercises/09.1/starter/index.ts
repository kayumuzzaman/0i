export type Dtype = "fp32" | "fp16" | "q8" | "q4";

/**
 * Bytes needed to store the weights of a model with `params` parameters at the given dtype,
 * ignoring everything else a real file holds (scales, unquantised layers, tokenizer).
 *
 * This starter works for fp16, which stores 16 bits (2 bytes) per parameter, but it uses 2 bytes for
 * every dtype. YOUR CHANGE: use the bits each dtype names: fp32 is 32 bits, fp16 is 16, q8 is 8 and
 * q4 is 4. A result that is not a whole number of bytes rounds up (7 parameters at q4 need 4 bytes).
 *
 * Contract (the tests check exactly this): throw an Error for an unknown dtype, for `params` that is
 * not a positive safe integer, and for a result that is not a safe integer.
 */
export function weightBytes(params: number, dtype: Dtype): number {
  if (!Number.isSafeInteger(params) || params <= 0) {
    throw new Error("params must be a positive safe integer");
  }
  void dtype;
  const bytes = params * 2;
  if (!Number.isSafeInteger(bytes)) throw new Error("size overflow");
  return bytes;
}
