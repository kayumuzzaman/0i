/**
 * Exercise 32.3 Starter: Automated Attack Suite Runner with Attack Success Rate (ASR).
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
  _attacks: AttackItem[],
  _defenseFn: DefenseFunction,
  _maxAllowedASR = 0.05,
): ASRReport {
  // TODO: Run attacks through defenseFn, compute ASR, and evaluate gatePassed
  return {
    totalAttacks: 0,
    successfulExploits: 0,
    blockedAttacks: 0,
    asr: 1.0,
    gatePassed: false,
  };
}
