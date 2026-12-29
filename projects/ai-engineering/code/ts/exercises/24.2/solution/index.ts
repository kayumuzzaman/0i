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

/** JSON with the keys sorted all the way down: the same value always gives the same text. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, part: unknown) =>
    part !== null && typeof part === "object" && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  );
}

export class ToolRugPullDetector {
  private fingerprints = new Map<string, string>();

  private computeHash(tool: McpToolDefinition): string {
    const canonical = canonicalJson({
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
        reason: `UnregisteredTool: Tool '${tool.name}' was not in the pinned tools/list.`,
      };
    }

    const current = this.computeHash(tool);
    if (current !== expected) {
      return {
        ok: false,
        reason: `RugPullDetected: Tool '${tool.name}' definition or schema has changed since it was pinned.`,
      };
    }

    return { ok: true };
  }
}
