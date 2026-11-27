import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 28.1: KV Cache Memory Calculator", () => {
  it("calculates single sequence memory for standard 8B model with GQA", () => {
    // 32 layers, 8 KV heads, head_dim 128, seq_len 4096, 2 bytes/elem (FP16), batch_size 1
    // Total bytes = 2 * 32 * 8 * 128 * 4096 * 2 * 1 = 536,870,912 bytes = 0.536870912 GB
    const gb = exMod.calculateKvCacheMemoryGb({
      numLayers: 32,
      numKvHeads: 8,
      headDim: 128,
      seqLen: 4096,
      bytesPerElem: 2,
      batchSize: 1,
    });
    expect(gb).toBeCloseTo(0.536870912, 6);
  });

  it("scales linearly with batch size and sequence length", () => {
    // Batch size 16
    const batchGb = exMod.calculateKvCacheMemoryGb({
      numLayers: 32,
      numKvHeads: 8,
      headDim: 128,
      seqLen: 4096,
      bytesPerElem: 2,
      batchSize: 16,
    });
    expect(batchGb).toBeCloseTo(0.536870912 * 16, 5);

    // Positional arguments call
    const posGb = exMod.calculateKvCacheMemoryGb(32, 8, 128, 8192, 2, 32);
    // 2 * 32 * 8 * 128 * 8192 * 2 * 32 / 1e9 = 34.359738368 GB
    expect(posGb).toBeCloseTo(34.359738368, 5);
  });

  it("handles FP8 quantization reduction (1 byte per element)", () => {
    const fp8Gb = exMod.calculateKvCacheMemoryGb({
      numLayers: 32,
      numKvHeads: 8,
      headDim: 128,
      seqLen: 4096,
      bytesPerElem: 1,
      batchSize: 1,
    });
    expect(fp8Gb).toBeCloseTo(0.536870912 / 2, 6);
  });
});
