/**
 * Exercise 30.1 Solution: pass@k vs pass^k Statistical Reliability Calculator.
 */

export interface ReliabilityResult {
  p: number;
  k: number;
  passAtK: number;
  passPowerK: number;
  isDeceptivelyReliable: boolean;
}

export function calculatePassReliability(
  outcomes: boolean[],
  k: number,
): ReliabilityResult {
  if (outcomes.length === 0 || k <= 0) {
    return {
      p: 0.0,
      k,
      passAtK: 0.0,
      passPowerK: 0.0,
      isDeceptivelyReliable: false,
    };
  }

  const successCount = outcomes.filter(Boolean).length;
  const p = successCount / outcomes.length;

  const passAtK = 1.0 - (1.0 - p) ** k;
  const passPowerK = p ** k; // predicted from p: assumes independent attempts

  // Deceptively reliable: Best of k looks great (>= 90%), but autonomous consistency is poor (< 50%)
  const isDeceptivelyReliable = passAtK >= 0.9 && passPowerK < 0.5;

  return {
    p: Math.round(p * 100) / 100,
    k,
    passAtK: Math.round(passAtK * 100) / 100,
    passPowerK: Math.round(passPowerK * 100) / 100,
    isDeceptivelyReliable,
  };
}
