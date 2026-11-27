/**
 * Exercise 22.2 Solution: resource-bounded execution (TypeScript track).
 *
 * The timeout and byte ceiling are enforced by the shared OS-process sandbox:
 * the child is killed at the deadline and killed again if it floods stdout.
 * There is no in-process thread race that can leave a runaway function alive.
 */

import {
  createSandbox,
  type SandboxCommand,
} from "../../../shared/sandbox/index.ts";

export interface BoundedResult {
  output: string;
  truncated: boolean;
  timedOut: boolean;
}

export class BoundedExecutionGuard {
  constructor(
    public maxOutputBytes: number = 1024,
    public timeoutMs: number = 500,
  ) {}

  async run(command: SandboxCommand, input?: string): Promise<BoundedResult> {
    const sandbox = createSandbox({
      maxOutputBytes: this.maxOutputBytes,
      timeoutMs: this.timeoutMs,
    });
    try {
      const result = await sandbox.run(command, input);
      return {
        output: result.stdout,
        truncated: result.exitCode === 125,
        timedOut: result.exitCode === 124,
      };
    } finally {
      sandbox.close();
    }
  }
}
