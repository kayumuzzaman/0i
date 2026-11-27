/**
 * Exercise 26.1: Audio Chunk Resampler
 * Resamples PCM buffer length based on inRate and outRate.
 */

export function resampleAudioChunk(
  samples: number[],
  inRate: number,
  outRate: number,
): number[] {
  if (samples.length === 0 || inRate === outRate) {
    return [...samples];
  }

  const targetLength = Math.floor(samples.length * (outRate / inRate));
  const resampled: number[] = new Array(targetLength);
  const ratio = inRate / outRate;

  for (let i = 0; i < targetLength; i++) {
    const originPos = i * ratio;
    const idx0 = Math.floor(originPos);
    const idx1 = Math.min(idx0 + 1, samples.length - 1);
    const fraction = originPos - idx0;

    const val = (1 - fraction) * samples[idx0] + fraction * samples[idx1];
    resampled[i] = Number(val.toFixed(4));
  }

  return resampled;
}
