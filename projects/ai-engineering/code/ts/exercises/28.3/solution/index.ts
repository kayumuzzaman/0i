/**
 * Exercise 28.3: Roofline Model Arithmetic Intensity & Bound Classifier
 * Analyzes GPU memory vs compute bottlenecks and calculates achievable performance.
 */

export interface RooflineGpuSpecs {
  peakTflops: number; // e.g. 312 for H100 FP16
  memoryBandwidthGbPerSec: number; // e.g. 3350 for H100 SXM5
}

export interface KernelWorkload {
  totalFlops: number;
  totalBytes: number;
}

export interface RooflineAnalysis {
  arithmeticIntensity: number; // FLOPs/byte
  ridgePointIntensity: number; // Knee point FLOPs/byte
  bound: "memory-bound" | "compute-bound";
  achievableTflops: number;
  efficiencyPercent: number; // achievableTflops / peakTflops * 100
}

export function analyzeRoofline(
  gpu: RooflineGpuSpecs,
  workload: KernelWorkload,
): RooflineAnalysis {
  if (gpu.peakTflops <= 0 || gpu.memoryBandwidthGbPerSec <= 0) {
    throw new Error("GPU specifications must be positive");
  }
  if (workload.totalFlops <= 0 || workload.totalBytes <= 0) {
    throw new Error("Workload FLOPs and bytes must be positive");
  }

  const arithmeticIntensity = workload.totalFlops / workload.totalBytes;
  // Knee point = (peakTflops * 1e12) / (bandwidthGb * 1e9) = (peakTflops * 1000) / bandwidthGb
  const ridgePointIntensity =
    (gpu.peakTflops * 1000) / gpu.memoryBandwidthGbPerSec;

  const isMemoryBound = arithmeticIntensity < ridgePointIntensity;
  const bound = isMemoryBound ? "memory-bound" : "compute-bound";

  let achievableTflops: number;
  if (isMemoryBound) {
    // TFLOPs = (intensity * bandwidthBytes) / 1e12 = (intensity * bandwidthGb * 1e9) / 1e12 = (intensity * bandwidthGb) / 1000
    achievableTflops =
      (arithmeticIntensity * gpu.memoryBandwidthGbPerSec) / 1000;
  } else {
    achievableTflops = gpu.peakTflops;
  }

  const efficiencyPercent = (achievableTflops / gpu.peakTflops) * 100;

  return {
    arithmeticIntensity,
    ridgePointIntensity,
    bound,
    achievableTflops,
    efficiencyPercent,
  };
}
