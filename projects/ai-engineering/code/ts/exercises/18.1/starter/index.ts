/**
 * Exercise 18.1: Loop and Cycle Detection in Tool Selection (Starter)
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

export function canonicalJson(_obj: unknown): string {
  // TODO: Sort keys deterministically and return JSON string
  throw new Error("TODO: implement canonicalJson");
}

export function canonicalizeCall(_call: ToolCall): string {
  // TODO: Return canonical string "tool_name:{sorted_json_args}"
  throw new Error("TODO: implement canonicalizeCall");
}

export class CycleDetector {
  private signatures: string[] = [];
  readonly maxHistory: number;

  constructor(maxHistory = 50) {
    this.maxHistory = maxHistory;
  }

  record(_call: ToolCall): CycleDetectionResult {
    // TODO: Record signature and check for cycles
    throw new Error("TODO: implement CycleDetector.record");
  }

  checkCycle(): CycleDetectionResult {
    // TODO: Check if signatures end with repeated cycle of period 1..N
    throw new Error("TODO: implement CycleDetector.checkCycle");
  }

  reset(): void {
    this.signatures = [];
  }

  getHistory(): readonly string[] {
    return this.signatures;
  }
}
