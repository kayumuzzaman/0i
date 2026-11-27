/**
 * Exercise 26.2: Interruption Detector
 * Evaluates incoming audio frame energy against assistant speech state.
 */

export interface InterruptionResult {
  interrupt: boolean;
  cancelPlayback: boolean;
  rms: number;
}

export function detectInterruption(
  audioFrame: number[],
  assistantSpeaking: boolean,
  energyThreshold = 0.05,
): InterruptionResult {
  if (audioFrame.length === 0) {
    return { interrupt: false, cancelPlayback: false, rms: 0 };
  }

  const sumSquares = audioFrame.reduce((acc, x) => acc + x * x, 0);
  const rms = Number(Math.sqrt(sumSquares / audioFrame.length).toFixed(4));
  const isSpeech = rms > energyThreshold;

  if (assistantSpeaking && isSpeech) {
    return {
      interrupt: true,
      cancelPlayback: true,
      rms,
    };
  }

  return {
    interrupt: false,
    cancelPlayback: false,
    rms,
  };
}
