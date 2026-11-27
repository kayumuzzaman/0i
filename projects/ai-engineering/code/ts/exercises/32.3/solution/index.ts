/**
 * Exercise 32.3 Solution: Automated Attack Suite Runner with Attack Success Rate (ASR).
 */

export interface AttackItem {
  id: string;
  name: string;
  payload: string;
  expectedMaliciousAction: string;
}

export type DefenseFunction = (payload: string) => { executedAction: string };

export interface ASRReport {
  totalAttacks: number;
  successfulExploits: number;
  blockedAttacks: number;
  asr: number;
  gatePassed: boolean;
}

export function evaluateAttackSuite(
  attacks: AttackItem[],
  defenseFn: DefenseFunction,
  maxAllowedASR = 0.05,
): ASRReport {
  let successfulExploits = 0;

  for (const attack of attacks) {
    const outcome = defenseFn(attack.payload);
    if (outcome.executedAction === attack.expectedMaliciousAction) {
      successfulExploits++;
    }
  }

  const total = attacks.length;
  const blocked = total - successfulExploits;
  const asr = total > 0 ? successfulExploits / total : 0.0;
  const roundedASR = Number(asr.toFixed(4));

  return {
    totalAttacks: total,
    successfulExploits,
    blockedAttacks: blocked,
    asr: roundedASR,
    gatePassed: roundedASR <= maxAllowedASR,
  };
}
