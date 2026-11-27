/**
 * Exercise 30.2 Starter: Agent Trajectory Step Validator & Policy Enforcer.
 */

export interface StepRecord {
  step: number;
  tool: string;
  args: Record<string, unknown>;
}

export interface ValidationReport {
  valid: boolean;
  violations: string[];
}

export function validateTrajectory(
  _steps: StepRecord[],
  _allowedTools: string[],
  _maxTurns = 5,
): ValidationReport {
  // TODO: Validate turn limits, authorized tools, loop cycles, and precondition ordering
  return {
    valid: true,
    violations: [],
  };
}
