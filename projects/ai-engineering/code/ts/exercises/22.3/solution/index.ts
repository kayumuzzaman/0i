/**
 * Exercise 22.3 Solution: Scoped Ephemeral Credential Generator & Validator (Stretch).
 */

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
  private tokens = new Map<string, CredentialScope>();
  private nextId = 1;

  issueToken(scope: CredentialScope): string {
    const token = `eph_tok_${this.nextId++}_${Date.now()}`;
    this.tokens.set(token, { ...scope });
    return token;
  }

  validateQuery(
    token: string,
    query: string,
    nowMs: number,
  ): QueryValidationResult {
    const scope = this.tokens.get(token);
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
