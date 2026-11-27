/**
 * Lab 22: Sandboxes & Permissions (Starter, TypeScript track).
 *
 * Implement the wrapper around the shared OS-process sandbox in
 * `../../../shared/sandbox/index.ts`, then add a read-only-role policy.
 */

import type { SandboxCommand } from "../../../shared/sandbox/index.ts";

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  durationMs: number;
}

export interface SandboxConfig {
  timeoutMs?: number;
  maxOutputBytes?: number;
}

export interface EphemeralCredential {
  token: string;
  role: "read_only";
  expiresAt: number;
}

export const INCIDENT_CSV = "id,minutes\n";

export function isReadOnlyScript(_script: string): boolean {
  // TODO: fail closed on SQL mutations, even lowercase or inside a string.
  return true;
}

export class LocalSandbox {
  get workdir(): string {
    return "";
  }

  writeFile(_relativePath: string, _content: string): void {}

  async execute(_command: SandboxCommand): Promise<ExecutionResult> {
    // TODO: delegate to createSandbox() so a real child process is started.
    return {
      stdout: "",
      stderr: "",
      exitCode: 0,
      timedOut: false,
      durationMs: 0,
    };
  }

  close(): void {}
}

export class DataAnalysisCodeAgent {
  constructor(public sandbox: LocalSandbox) {}

  async analyzeIncidents(
    _script: string,
    _credential?: EphemeralCredential,
    _nowMs?: number,
  ): Promise<{ summary: string; result?: unknown }> {
    // TODO: check the credential, write the script, execute it via the sandbox
    // and parse the metrics the child actually computed.
    return { summary: "Not implemented" };
  }
}
