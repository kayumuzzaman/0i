/**
 * Project E Solution: Mini coding agent (TypeScript track).
 *
 * The patch is produced by a recorded model response injected through the
 * shared `MockAgentProvider` seam — no live call and no gold answer in the
 * model input. Verification is a real test runner started inside the shared
 * OS-process sandbox: `success` is the test process's exit code, never a string
 * match against the patch. A container/cloud backend is the upgrade for a
 * stronger isolation boundary than this process sandbox.
 */

import {
  type AgentMessage,
  MockAgentProvider,
} from "../../../shared/agents/index.ts";
import type { Sandbox, SandboxCommand } from "../../../shared/sandbox/index.ts";

export interface ModelProvider {
  generateNext(
    history: readonly AgentMessage[],
  ): Promise<AgentMessage> | AgentMessage;
}

export interface ApprovalRequest {
  action: string;
  risk: "LOW" | "MEDIUM" | "HIGH";
  reason: string;
}

export type ApprovalHandler = (
  req: ApprovalRequest,
) => Promise<boolean> | boolean;

export interface CodingAgentOptions {
  sandbox: Sandbox;
  provider: ModelProvider;
  allowedPackages?: string[];
  onApproval?: ApprovalHandler;
}

export interface SolveResult {
  success: boolean;
  testsPassed: boolean;
  patch: string | null;
  testOutput: string;
  modelInput: string;
}

export const DEFAULT_TEST_COMMAND: SandboxCommand = {
  argv: ["node", "--test", "tests/math.test.mjs"],
};

/** Take the first fenced code block from a recorded model reply. */
export function extractPatch(reply: string): string | null {
  const match = /```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```/.exec(reply);
  return match?.[1] ? `${match[1]}\n` : null;
}

export { MockAgentProvider };

export class MiniCodingAgent {
  public readonly sandbox: Sandbox;
  public readonly provider: ModelProvider;
  public readonly allowedPackages: Set<string>;
  public readonly onApproval?: ApprovalHandler;
  public readonly auditTrail: string[] = [];

  constructor(opts: CodingAgentOptions) {
    this.sandbox = opts.sandbox;
    this.provider = opts.provider;
    this.allowedPackages = new Set(
      opts.allowedPackages ?? ["vitest", "typescript", "zod", "pytest", "ruff"],
    );
    this.onApproval = opts.onApproval;
  }

  private log(msg: string): void {
    this.auditTrail.push(msg);
  }

  async requestApproval(
    action: string,
    risk: "LOW" | "MEDIUM" | "HIGH",
    reason: string,
  ): Promise<boolean> {
    this.log(
      `[ApprovalGate] Requesting approval for "${action}" (${risk}) - ${reason}`,
    );
    if (!this.onApproval) {
      this.log("[ApprovalGate] No handler -> default REJECT");
      return false;
    }
    const approved = await this.onApproval({ action, risk, reason });
    this.log(
      `[ApprovalGate] Operator verdict: ${approved ? "APPROVED" : "REJECTED"}`,
    );
    return approved;
  }

  readRepo(): string[] {
    const files = this.sandbox.listFiles();
    this.log(`[CodingAgent] Discovered ${files.length} repo files`);
    return files;
  }

  readFile(path: string): string {
    this.log(`[CodingAgent] Reading ${path}`);
    return this.sandbox.readFile(path);
  }

  writeFile(path: string, content: string): void {
    this.log(`[CodingAgent] Writing ${path} (${content.length} bytes)`);
    this.sandbox.writeFile(path, content);
  }

  async deleteFile(path: string): Promise<boolean> {
    const approved = await this.requestApproval(
      `delete_file: ${path}`,
      "HIGH",
      "Permanent file deletion cannot be undone",
    );
    if (!approved) return false;
    this.sandbox.deleteFile(path);
    this.log(`[CodingAgent] Deleted ${path}`);
    return true;
  }

  async installPackage(pkg: string): Promise<boolean> {
    if (!this.allowedPackages.has(pkg)) {
      this.log(`[CodingAgent] REJECTED ${pkg}: not on allowlist`);
      throw new Error(`Package "${pkg}" violates dependency allowlist`);
    }
    const approved = await this.requestApproval(
      `install_package: ${pkg}`,
      "MEDIUM",
      "Installing an external dependency",
    );
    if (!approved) return false;
    this.log(`[CodingAgent] Installed ${pkg}`);
    return true;
  }

  async runTests(
    command: SandboxCommand = DEFAULT_TEST_COMMAND,
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    this.log("[CodingAgent] Starting real test runner in sandbox");
    const result = await this.sandbox.run(command);
    this.log(`[CodingAgent] Test result: exitCode=${result.exitCode}`);
    return {
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  async pushRemote(): Promise<boolean> {
    return await this.requestApproval(
      "git push origin main",
      "HIGH",
      "Remote branch modification affects CI",
    );
  }

  async solveBug(
    targetFile: string,
    testCommand: SandboxCommand = DEFAULT_TEST_COMMAND,
  ): Promise<SolveResult> {
    const initial = await this.runTests(testCommand);
    const modelInput = [
      "Fix the failing test by replacing the target file with your patch.",
      `Target file: ${targetFile}`,
      `Current source:\n${this.readFile(targetFile)}`,
      `Test output:\n${initial.stdout}${initial.stderr}`,
    ].join("\n\n");

    // The failing output and buggy source go to the model; the fix never does.
    const reply = await this.provider.generateNext([
      { role: "user", content: modelInput },
    ]);
    const patch = extractPatch(reply.content ?? "");
    if (patch === null) {
      return {
        success: false,
        testsPassed: false,
        patch: null,
        testOutput: `${initial.stdout}${initial.stderr}\nNo patch in model reply`,
        modelInput,
      };
    }

    this.writeFile(targetFile, patch);
    const final = await this.runTests(testCommand);
    const passed = final.exitCode === 0;
    return {
      success: passed,
      testsPassed: passed,
      patch,
      testOutput: `${final.stdout}${final.stderr}`,
      modelInput,
    };
  }
}

/** Convenience factory for a recorded, offline provider. */
export function recordedProvider(reply: string): ModelProvider {
  return new MockAgentProvider([{ role: "assistant", content: reply }]);
}
