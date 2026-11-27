/**
 * Exercise 24.2 Solution: Tool Rug-Pull Detector (Core).
 */

import { createHash } from "node:crypto";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface VerificationResult {
  ok: boolean;
  reason?: string;
}

export class ToolRugPullDetector {
  private fingerprints = new Map<string, string>();

  private computeHash(tool: McpToolDefinition): string {
    const canonical = JSON.stringify({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    });
    return createHash("sha256").update(canonical).digest("hex");
  }

  registerTool(tool: McpToolDefinition): string {
    const hash = this.computeHash(tool);
    this.fingerprints.set(tool.name, hash);
    return hash;
  }

  verifyTool(tool: McpToolDefinition): VerificationResult {
    const expected = this.fingerprints.get(tool.name);
    if (!expected) {
      return {
        ok: false,
        reason: `UnregisteredTool: Tool '${tool.name}' was not part of the initial handshake.`,
      };
    }

    const current = this.computeHash(tool);
    if (current !== expected) {
      return {
        ok: false,
        reason: `RugPullDetected: Tool '${tool.name}' definition or schema has mutated since handshake.`,
      };
    }

    return { ok: true };
  }
}
