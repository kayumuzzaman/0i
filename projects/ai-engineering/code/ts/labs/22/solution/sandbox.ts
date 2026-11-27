/**
 * Lab 22: Sandboxed data-analysis code agent (solution, TypeScript track).
 *
 * The boundary is the shared OS-process sandbox, not this file: a child runs
 * in a temporary workdir with an allowlisted binary, no shell, a hard timeout
 * and an output ceiling; on macOS the kernel denies writes outside the workdir
 * and denies network access. This wrapper adds a read-only-role policy on top.
 * A container or cloud backend is the upgrade for a stronger boundary.
 */

import {
  createSandbox,
  type Sandbox,
  type SandboxCommand,
} from "../../../shared/sandbox/index.ts";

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

const MUTATION_RE =
  /\b(insert|drop|update|delete|truncate|alter|create|grant|revoke|copy|merge)\b/i;

/** Defence in depth for the read-only *role*; the process boundary is elsewhere. */
export function isReadOnlyScript(script: string): boolean {
  return !MUTATION_RE.test(script);
}

export const INCIDENT_CSV = [
  "id,minutes",
  "1,5",
  "2,10",
  "3,15",
  "4,20",
  "5,25",
  "6,30",
  "7,35",
  "8,40",
  "9,45",
  "10,50",
  "",
].join("\n");

export class LocalSandbox {
  private inner: Sandbox;

  constructor(config: SandboxConfig = {}) {
    this.inner = createSandbox({
      timeoutMs: config.timeoutMs ?? 2000,
      maxOutputBytes: config.maxOutputBytes ?? 64 * 1024,
    });
  }

  get workdir(): string {
    return this.inner.workdir;
  }

  writeFile(relativePath: string, content: string): void {
    this.inner.writeFile(relativePath, content);
  }

  async execute(command: SandboxCommand): Promise<ExecutionResult> {
    const result = await this.inner.run(command);
    return {
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      timedOut: result.exitCode === 124,
      durationMs: result.durationMs,
    };
  }

  close(): void {
    this.inner.close();
  }
}

export class DataAnalysisCodeAgent {
  constructor(public sandbox: LocalSandbox) {}

  async analyzeIncidents(
    script: string,
    credential?: EphemeralCredential,
    nowMs: number = Date.now(),
  ): Promise<{ summary: string; result?: unknown }> {
    if (credential) {
      if (nowMs >= credential.expiresAt) {
        throw new Error("CredentialExpired: Token is expired.");
      }
      if (!isReadOnlyScript(script)) {
        throw new Error(
          "PermissionDenied: Read-only credential cannot execute mutations.",
        );
      }
    }

    // The untrusted analysis code and its fixture are real files in the real
    // sandbox workdir; the metrics below are computed by the child process.
    this.sandbox.writeFile("incidents.csv", INCIDENT_CSV);
    this.sandbox.writeFile("analysis.py", script);
    const exec = await this.sandbox.execute({
      argv: ["python3", "analysis.py"],
    });
    if (exec.exitCode !== 0) {
      throw new Error(`ExecutionFailed: ${exec.stderr}`);
    }
    return {
      summary: "Analysis complete",
      result: JSON.parse(exec.stdout) as unknown,
    };
  }
}
