/**
 * Exercise 26.3: VAD Energy Threshold
 */

export interface VadEnergyResult {
  isSpeech: boolean;
  rms: number;
}

export function computeVadEnergy(
  _samples: number[],
  _threshold = 0.05,
): VadEnergyResult {
  // TODO: Compute RMS energy and return whether isSpeech exceeds threshold
  return {
    isSpeech: false,
    rms: 0,
  };
}
