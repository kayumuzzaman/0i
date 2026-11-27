export interface KvCacheConfig {
  numLayers: number;
  numKvHeads: number;
  headDim: number;
  seqLen: number;
  bytesPerElem?: number; // default 2 (FP16/BF16)
  batchSize?: number; // default 1
}

export function calculateKvCacheMemoryGb(
  config: KvCacheConfig | number,
  numKvHeads?: number,
  headDim?: number,
  seqLen?: number,
  bytesPerElem = 2,
  batchSize = 1,
): number {
  if (typeof config === "object") {
    const {
      numLayers,
      numKvHeads: kvHeads,
      headDim: dim,
      seqLen: len,
      bytesPerElem: bpe = 2,
      batchSize: bs = 1,
    } = config;
    const totalBytes = 2 * numLayers * kvHeads * dim * len * bpe * bs;
    return totalBytes / 1e9;
  }

  const numLayers = config;
  const kvHeads = numKvHeads ?? 0;
  const dim = headDim ?? 0;
  const len = seqLen ?? 0;
  const totalBytes =
    2 * numLayers * kvHeads * dim * len * bytesPerElem * batchSize;
  return totalBytes / 1e9;
}
