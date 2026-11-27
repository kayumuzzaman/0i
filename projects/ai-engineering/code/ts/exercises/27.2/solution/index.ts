/**
 * Exercise 27.2: LoRA Parameter and Memory Calculator
 * Computes base vs adapter parameters, compression ratio, and adapter scaling.
 */

export interface LoraConfig {
  dIn: number;
  dOut: number;
  r: number;
  alpha: number;
  targetModules?: number;
}

export interface LoraStats {
  baseParams: number;
  adapterParams: number;
  paramReductionPercent: number;
  scalingFactor: number;
}

export function computeLoraStats(config: LoraConfig): LoraStats {
  if (config.dIn <= 0 || config.dOut <= 0 || config.r <= 0) {
    throw new Error("Dimensions and rank must be positive");
  }
  const modules = config.targetModules ?? 1;
  const baseParams = config.dIn * config.dOut * modules;
  const adapterParams =
    (config.dIn * config.r + config.r * config.dOut) * modules;
  const paramReductionPercent =
    ((baseParams - adapterParams) / baseParams) * 100;
  const scalingFactor = config.alpha / config.r;

  return {
    baseParams,
    adapterParams,
    paramReductionPercent,
    scalingFactor,
  };
}
