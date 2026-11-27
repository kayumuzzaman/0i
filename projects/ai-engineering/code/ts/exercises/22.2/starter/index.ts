/**
 * Exercise 22.2: Resource-bounded execution (Core, TypeScript track).
 *
 * Delegate the timeout and byte ceiling to the shared process sandbox at
 * `../../../shared/sandbox/index.ts`; do not implement them with a timer race.
 */

import type { SandboxCommand } from "../../../shared/sandbox/index.ts";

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

  async run(_command: SandboxCommand, _input?: string): Promise<BoundedResult> {
    // TODO: create a sandbox, run the command and map exit codes 124/125 to
    // timedOut/truncated. Always close the sandbox.
    return { output: "", truncated: false, timedOut: false };
  }
}
