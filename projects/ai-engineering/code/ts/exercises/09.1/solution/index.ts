export type Dtype = "fp32" | "fp16" | "q8" | "q4";

const BITS: Record<Dtype, bigint> = { fp32: 32n, fp16: 16n, q8: 8n, q4: 4n };

export function weightBytes(params: number, dtype: Dtype): number {
  if (!Number.isSafeInteger(params) || params <= 0) {
    throw new Error("params must be a positive safe integer");
  }
  if (!Object.hasOwn(BITS, dtype))
    throw new Error(`unknown dtype ${String(dtype)}`);
  // BigInt keeps the bit count exact even when params * bits passes 2**53.
  const bytes = (BigInt(params) * BITS[dtype] + 7n) / 8n;
  if (bytes > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("size overflow");
  return Number(bytes);
}
