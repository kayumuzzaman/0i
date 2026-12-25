/**
 * Exercise 22.3: Scoped Ephemeral Credential Generator & Validator (Stretch).
 *
 * Implement scoped, short-lived credential issuance and query validation
 * for least-privilege agent database access.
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
  issueToken(_scope: CredentialScope): string {
    // TODO: make a token of 32 random bytes and save the scope under its SHA-256
    return "token_placeholder";
  }

  validateQuery(
    _token: string,
    _query: string,
    _nowMs: number,
  ): QueryValidationResult {
    // TODO: validate token existence, expiry, operation safety, and table permissions
    return { allowed: false, reason: "Not implemented" };
  }
}
