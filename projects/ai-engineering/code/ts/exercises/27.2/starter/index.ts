/**
 * Exercise 27.2: LoRA Parameter and Memory Calculator
 * Starter template.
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

export function computeLoraStats(_config: LoraConfig): LoraStats {
  // TODO: Compute base params, adapter params, reduction percent, scaling factor
  return {
    baseParams: 0,
    adapterParams: 0,
    paramReductionPercent: 0,
    scalingFactor: 0,
  };
}
