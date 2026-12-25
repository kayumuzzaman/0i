/**
 * Exercise 22.3 Solution: Scoped Ephemeral Credential Generator & Validator (Stretch).
 */
import { createHash, randomBytes } from "node:crypto";

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

export interface CredentialScope {
  role: "read_only" | "read_write";
  allowedTables: string[];
  expiresAtMs: number;
}

export interface QueryValidationResult {
  allowed: boolean;
  reason?: string;
}

export class EphemeralCredentialManager {
  /** Keyed by the SHA-256 of the token: a leaked store holds no usable token. */
  private tokens = new Map<string, CredentialScope>();

  issueToken(scope: CredentialScope): string {
    // 32 random bytes. A counter and a clock can be guessed.
    const token = `eph_tok_${randomBytes(32).toString("base64url")}`;
    this.tokens.set(sha256(token), { ...scope });
    return token;
  }

  validateQuery(
    token: string,
    query: string,
    nowMs: number,
  ): QueryValidationResult {
    const scope = this.tokens.get(sha256(token));
    if (!scope) {
      return { allowed: false, reason: "Invalid token" };
    }

    if (nowMs >= scope.expiresAtMs) {
      return { allowed: false, reason: "Token expired" };
    }

    const trimmed = query.trim().toUpperCase();

    // Check operation
    if (scope.role === "read_only") {
      if (!trimmed.startsWith("SELECT")) {
        return {
          allowed: false,
          reason: "Read-only role permits only SELECT statements",
        };
      }
    }

    // Check allowed tables
    const tableMatches = [
      ...trimmed.matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+([A-Z0-9_]+)/gi),
    ];
    for (const match of tableMatches) {
      const accessedTable = match[1].toLowerCase();
      const hasTable = scope.allowedTables.some(
        (t) => t.toLowerCase() === accessedTable,
      );
      if (!hasTable) {
        return {
          allowed: false,
          reason: `Access to table '${accessedTable}' denied by token scope`,
        };
      }
    }

    return { allowed: true };
  }
}
