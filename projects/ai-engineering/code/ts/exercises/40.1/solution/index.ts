/**
 * Exercise 40.1 Solution: OAuth Scoped Token Exchange & Validation
 */
import { createHash } from "node:crypto";

export interface ClientProfile {
  clientId: string;
  secretHash: string;
  allowedScopes: string[];
}

export class OAuthTokenExchange {
  private clients = new Map<string, ClientProfile>();
  private tokens = new Map<
    string,
    { clientId: string; scopes: string[]; expiresAt: number }
  >();

  registerClient(
    clientId: string,
    clientSecret: string,
    allowedScopes: string[],
  ): void {
    const secretHash = createHash("sha256").update(clientSecret).digest("hex");
    this.clients.set(clientId, { clientId, secretHash, allowedScopes });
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

    const hash = createHash("sha256").update(clientSecret).digest("hex");
    if (hash !== client.secretHash) throw new Error("Invalid client secret");

    const scopes = requestedScope.split(" ").filter(Boolean);
    if (!scopes.every((s) => client.allowedScopes.includes(s))) {
      throw new Error(`Forbidden: requested scope exceeds allowed scopes`);
    }

    const token = `mcp_oauth_${clientId}_${createHash("sha256")
      .update(`${clientId}:${nowSeconds}:${requestedScope}`)
      .digest("hex")
      .slice(0, 16)}`;

    this.tokens.set(token, {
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
    const record = this.tokens.get(token);
    if (!record) return { valid: false, error: "Invalid token" };
    if (nowSeconds >= record.expiresAt)
      return { valid: false, error: "Token expired" };
    if (!record.scopes.includes(requiredScope))
      return { valid: false, error: "Insufficient scope" };

    return { valid: true, clientId: record.clientId };
  }
}
