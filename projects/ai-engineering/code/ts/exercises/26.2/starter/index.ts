/**
 * Exercise 26.2: Interruption Detector
 */

export interface InterruptionResult {
  interrupt: boolean;
  cancelPlayback: boolean;
  rms: number;
}

export function detectInterruption(
  _audioFrame: number[],
  _assistantSpeaking: boolean,
  _energyThreshold = 0.05,
): InterruptionResult {
  // TODO: Calculate RMS energy and trigger cancellation if user speaks during playback
  return {
    interrupt: false,
    cancelPlayback: false,
    rms: 0,
  };
}
