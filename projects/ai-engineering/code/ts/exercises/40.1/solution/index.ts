/**
 * Exercise 40.1 Solution: OAuth Scoped Token Exchange & Validation
 */
import { createHash, randomBytes } from "node:crypto";

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

export interface ClientProfile {
  clientId: string;
  secretHash: string;
  allowedScopes: string[];
}

export class OAuthTokenExchange {
  private clients = new Map<string, ClientProfile>();
  /** Keyed by the SHA-256 of the token: a leaked store holds no usable token. */
  private tokens = new Map<
    string,
    { clientId: string; scopes: string[]; expiresAt: number }
  >();

  registerClient(
    clientId: string,
    clientSecret: string,
    allowedScopes: string[],
  ): void {
    this.clients.set(clientId, {
      clientId,
      secretHash: sha256(clientSecret),
      allowedScopes,
    });
  }

  exchangeToken(
    clientId: string,
    clientSecret: string,
    requestedScope: string,
    ttlSeconds = 3600,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): { accessToken: string; expiresIn: number; scope: string } {
    const client = this.clients.get(clientId);
    if (!client) throw new Error("Client not found");

    if (sha256(clientSecret) !== client.secretHash)
      throw new Error("Invalid client secret");

    const scopes = requestedScope.split(" ").filter(Boolean);
    if (!scopes.every((s) => client.allowedScopes.includes(s))) {
      throw new Error(`Forbidden: requested scope exceeds allowed scopes`);
    }

    // 32 random bytes. A hash of the client id and the time can be guessed.
    const token = `mcp_oauth_${randomBytes(32).toString("base64url")}`;
    this.tokens.set(sha256(token), {
      clientId,
      scopes,
      expiresAt: nowSeconds + ttlSeconds,
    });

    return { accessToken: token, expiresIn: ttlSeconds, scope: requestedScope };
  }

  validateToken(
    token: string,
    requiredScope: string,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): { valid: boolean; clientId?: string; error?: string } {
    const record = this.tokens.get(sha256(token));
    if (!record) return { valid: false, error: "Invalid token" };
    if (nowSeconds >= record.expiresAt)
      return { valid: false, error: "Token expired" };
    if (!record.scopes.includes(requiredScope))
      return { valid: false, error: "Insufficient scope" };

    return { valid: true, clientId: record.clientId };
  }
}
