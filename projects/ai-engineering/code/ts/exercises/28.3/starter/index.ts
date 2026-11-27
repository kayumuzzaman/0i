/**
 * Exercise 28.3: Roofline Model Arithmetic Intensity & Bound Classifier
 * Starter template.
 */

export interface RooflineGpuSpecs {
  peakTflops: number;
  memoryBandwidthGbPerSec: number;
}

export interface KernelWorkload {
  totalFlops: number;
  totalBytes: number;
}

export interface RooflineAnalysis {
  arithmeticIntensity: number;
  ridgePointIntensity: number;
  bound: "memory-bound" | "compute-bound";
  achievableTflops: number;
  efficiencyPercent: number;
}

export function analyzeRoofline(
  _gpu: RooflineGpuSpecs,
  _workload: KernelWorkload,
): RooflineAnalysis {
  // TODO: Calculate arithmetic intensity, ridge point, bound classification, achievable TFLOPs and efficiency
  return {
    arithmeticIntensity: 0,
    ridgePointIntensity: 0,
    bound: "memory-bound",
    achievableTflops: 0,
    efficiencyPercent: 0,
  };
}
