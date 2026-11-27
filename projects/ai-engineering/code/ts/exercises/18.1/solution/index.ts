/**
 * Exercise 18.1: Loop and Cycle Detection in Tool Selection (Reference Solution)
 *
 * Autonomous agents can get stuck in infinite repetition or alternating loops
 * (e.g., T1 -> T2 -> T1 -> T2). This module detects repeating tool invocations
 * using canonical argument serialization and periodic sequence matching.
 */

import type { ToolCall } from "../../../shared/agents/index.ts";

export interface CycleDetectionResult {
  hasCycle: boolean;
  cycleLength?: number;
  repeatedSignature?: string;
  description?: string;
}

/**
 * Deterministically serialize any object into canonical JSON with sorted keys.
 */
export function canonicalJson(obj: unknown): string {
  if (obj === null || typeof obj !== "object") {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return `[${obj.map(canonicalJson).join(",")}]`;
  }
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  const pairs = keys.map(
    (k) =>
      `${JSON.stringify(k)}:${canonicalJson((obj as Record<string, unknown>)[k])}`,
  );
  return `{${pairs.join(",")}}`;
}

/**
 * Returns a canonical signature string for a tool call: "tool_name:{sorted_json_args}".
 */
export function canonicalizeCall(call: ToolCall): string {
  let parsed: unknown;
  if (typeof call.arguments === "string") {
    try {
      parsed = JSON.parse(call.arguments);
    } catch {
      parsed = call.arguments;
    }
  } else {
    parsed = call.arguments;
  }
  return `${call.name}:${canonicalJson(parsed)}`;
}

export class CycleDetector {
  private signatures: string[] = [];
  readonly maxHistory: number;

  constructor(maxHistory = 50) {
    this.maxHistory = maxHistory;
  }

  /**
   * Records a new tool call and evaluates whether a cycle or repetition has occurred.
   */
  record(call: ToolCall): CycleDetectionResult {
    const sig = canonicalizeCall(call);
    this.signatures.push(sig);
    if (this.signatures.length > this.maxHistory) {
      this.signatures.shift();
    }
    return this.checkCycle();
  }

  /**
   * Checks the current signature history for periodic cycles of length 1, 2, ..., N.
   */
  checkCycle(): CycleDetectionResult {
    const n = this.signatures.length;
    if (n < 2) {
      return { hasCycle: false };
    }

    // Check for periodic patterns of period L where the last 2*L calls repeat
    const maxPeriod = Math.floor(n / 2);
    for (let L = 1; L <= maxPeriod; L += 1) {
      const recent = this.signatures.slice(n - L);
      const previous = this.signatures.slice(n - 2 * L, n - L);

      const isMatch = recent.every((val, idx) => val === previous[idx]);
      if (isMatch) {
        const desc =
          L === 1
            ? `Immediate duplicate tool invocation detected: ${recent[0]}`
            : `Periodic tool cycle detected with period ${L}: [${recent.join(" -> ")}]`;
        return {
          hasCycle: true,
          cycleLength: L,
          repeatedSignature: recent[0],
          description: desc,
        };
      }
    }

    return { hasCycle: false };
  }

  reset(): void {
    this.signatures = [];
  }

  getHistory(): readonly string[] {
    return this.signatures;
  }
}
