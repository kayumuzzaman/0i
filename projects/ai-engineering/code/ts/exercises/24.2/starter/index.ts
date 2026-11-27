/**
 * Exercise 24.2: Tool Rug-Pull Detector (Core).
 *
 * Compute cryptographic signatures of tool definitions at negotiation time
 * and verify integrity before invoking tools, preventing OWASP MCP rug-pull attacks.
 */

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
  /**
   * Register negotiated tool and store its cryptographic fingerprint.
   */
  registerTool(_tool: McpToolDefinition): string {
    // TODO: compute fingerprint and save
    return "hash_placeholder";
  }

  /**
   * Verify an active tool against its negotiated fingerprint before execution.
   */
  verifyTool(_tool: McpToolDefinition): VerificationResult {
    // TODO: verify fingerprint matches
    return { ok: false, reason: "Not implemented" };
  }
}
