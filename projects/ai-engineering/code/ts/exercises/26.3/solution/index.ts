/**
 * Exercise 26.3: VAD Energy Threshold
 * Computes RMS energy of audio buffer and evaluates against energy threshold.
 */

export interface VadEnergyResult {
  isSpeech: boolean;
  rms: number;
}

export function computeVadEnergy(
  samples: number[],
  threshold = 0.05,
): VadEnergyResult {
  if (samples.length === 0) {
    return { isSpeech: false, rms: 0 };
  }

  const sumSquares = samples.reduce((acc, val) => acc + val * val, 0);
  const rms = Number(Math.sqrt(sumSquares / samples.length).toFixed(4));
  const isSpeech = rms > threshold;

  return {
    isSpeech,
    rms,
  };
}
