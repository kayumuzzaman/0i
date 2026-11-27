import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 28.3: Roofline Model Arithmetic Intensity", () => {
  const h100Gpu: ExModule.RooflineGpuSpecs = {
    peakTflops: 989, // H100 SXM FP16 Tensor Core peak
    memoryBandwidthGbPerSec: 3350, // 3.35 TB/s HBM3
  };

  it("classifies decode phase as memory-bound (intensity ~1 FLOP/byte)", () => {
    // Decode 1 token on 8B model: 16B FLOPs, 16GB weights read (16e9 bytes)
    const decodeWorkload: ExModule.KernelWorkload = {
      totalFlops: 16e9,
      totalBytes: 16e9,
    };

    const res = exMod.analyzeRoofline(h100Gpu, decodeWorkload);
    expect(res.arithmeticIntensity).toBe(1.0);
    expect(res.ridgePointIntensity).toBeCloseTo(295.22, 1); // 989000 / 3350
    expect(res.bound).toBe("memory-bound");
    expect(res.achievableTflops).toBeCloseTo(3.35, 2); // 1 * 3350 / 1000
    expect(res.efficiencyPercent).toBeCloseTo((3.35 / 989) * 100, 2);
  });

  it("classifies large-prompt prefill phase as compute-bound (intensity > ridge point)", () => {
    // Prefill 4096 tokens on 8B model: 4096 * 16B FLOPs = 65.5T FLOPs, 16GB weights + activations
    const prefillWorkload: ExModule.KernelWorkload = {
      totalFlops: 6.5536e13,
      totalBytes: 1.6e10, // ~4096 FLOPs/byte
    };

    const res = exMod.analyzeRoofline(h100Gpu, prefillWorkload);
    expect(res.arithmeticIntensity).toBeGreaterThan(res.ridgePointIntensity);
    expect(res.bound).toBe("compute-bound");
    expect(res.achievableTflops).toBe(989);
    expect(res.efficiencyPercent).toBe(100);
  });

  it("throws for non-positive GPU specs or workload metrics", () => {
    expect(() => {
      exMod.analyzeRoofline(
        { peakTflops: -1, memoryBandwidthGbPerSec: 100 },
        { totalFlops: 10, totalBytes: 10 },
      );
    }).toThrow();
  });
});
