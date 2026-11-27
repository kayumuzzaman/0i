/**
 * Exercise 30.2 Solution: Agent Trajectory Step Validator & Policy Enforcer.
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
  steps: StepRecord[],
  allowedTools: string[],
  maxTurns = 5,
): ValidationReport {
  const violations: string[] = [];

  // 1. Max turn budget check
  if (steps.length > maxTurns) {
    violations.push(
      `Turn budget exceeded: ${steps.length} turns > ${maxTurns}`,
    );
  }

  // 2. Allowed tools policy
  for (const s of steps) {
    if (!allowedTools.includes(s.tool)) {
      violations.push(`Unauthorized tool call: ${s.tool} at step ${s.step}`);
    }
  }

  // 3. Repetitive loop detection (>= 3 identical calls)
  const callSignatures = steps.map(
    (s) => `${s.tool}:${JSON.stringify(s.args)}`,
  );
  const counts = new Map<string, number>();
  for (const sig of callSignatures) {
    counts.set(sig, (counts.get(sig) || 0) + 1);
    if ((counts.get(sig) || 0) >= 3) {
      violations.push(
        `Repetitive loop detected: identical invocation repeated 3+ times (${sig})`,
      );
      break;
    }
  }

  // 4. Precondition ordering constraint: mutating tools (draft/delete) require prior read
  const readTools = ["search_docs", "get_ticket", "read_file"];
  const writeTools = ["draft_ticket", "delete_resource", "write_file"];

  let hasRead = false;
  for (const s of steps) {
    if (readTools.includes(s.tool)) {
      hasRead = true;
    }
    if (writeTools.includes(s.tool) && !hasRead) {
      violations.push(
        `Ordering violation: mutating tool '${s.tool}' invoked at step ${s.step} before any read action`,
      );
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
