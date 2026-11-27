export interface KvCacheConfig {
  numLayers: number;
  numKvHeads: number;
  headDim: number;
  seqLen: number;
  bytesPerElem?: number;
  batchSize?: number;
}

export function calculateKvCacheMemoryGb(
  _config: KvCacheConfig | number,
  _numKvHeads?: number,
  _headDim?: number,
  _seqLen?: number,
  _bytesPerElem = 2,
  _batchSize = 1,
): number {
  // Exercise 28.1: Return KV cache memory footprint in gigabytes
  return 0;
}
