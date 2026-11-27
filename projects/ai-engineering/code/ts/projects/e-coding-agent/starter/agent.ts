/**
 * Project E Starter: Mini Coding Agent (TypeScript track).
 *
 * Build the loop around the shared process sandbox and a recorded model seam:
 * real test -> model patch -> write patch -> real test. `success` must come
 * from the test process exit code, never from matching patch text.
 */

import type { AgentMessage } from "../../../shared/agents/index.ts";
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

export function extractPatch(_reply: string): string | null {
  // TODO: return the first fenced code block from the recorded model reply.
  return null;
}

export class MiniCodingAgent {
  public readonly sandbox: Sandbox;
  public readonly provider: ModelProvider;
  public readonly allowedPackages: Set<string>;
  public readonly onApproval?: ApprovalHandler;
  public readonly auditTrail: string[] = [];

  constructor(opts: CodingAgentOptions) {
    this.sandbox = opts.sandbox;
    this.provider = opts.provider;
    this.allowedPackages = new Set(opts.allowedPackages ?? []);
    this.onApproval = opts.onApproval;
  }

  async requestApproval(
    _action: string,
    _risk: "LOW" | "MEDIUM" | "HIGH",
    _reason: string,
  ): Promise<boolean> {
    return false;
  }

  readRepo(): string[] {
    return [];
  }

  readFile(_path: string): string {
    return "";
  }

  writeFile(_path: string, _content: string): void {}

  async deleteFile(_path: string): Promise<boolean> {
    return false;
  }

  async installPackage(_pkg: string): Promise<boolean> {
    return false;
  }

  async runTests(
    _command: SandboxCommand = DEFAULT_TEST_COMMAND,
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    return { exitCode: 1, stdout: "", stderr: "" };
  }

  async pushRemote(): Promise<boolean> {
    return false;
  }

  async solveBug(
    _targetFile: string,
    _testCommand: SandboxCommand = DEFAULT_TEST_COMMAND,
  ): Promise<SolveResult> {
    return {
      success: false,
      testsPassed: false,
      patch: null,
      testOutput: "",
      modelInput: "",
    };
  }
}

export function recordedProvider(_reply: string): ModelProvider {
  return { generateNext: async () => ({ role: "assistant", content: "" }) };
}
