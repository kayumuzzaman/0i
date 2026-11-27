/**
 * Exercise 38.2 Solution: JWT Auth & Team Tenant Isolation Filter
 */
import { createHmac } from "node:crypto";

export interface UserClaims {
  userId: string;
  teamId: string;
  roles: string[];
  accessGroups: string[];
  exp: number;
}

export class JwtTenantFilter {
  constructor(private secretKey: string) {}

  signClaims(claims: UserClaims): string {
    const header = Buffer.from(
      JSON.stringify({ alg: "HS256", typ: "JWT" }),
    ).toString("base64url");
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const signature = createHmac("sha256", this.secretKey)
      .update(`${header}.${payload}`)
      .digest("base64url");
    return `${header}.${payload}.${signature}`;
  }

  decodeAndValidate(
    token: string,
    requiredTeamId?: string,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): { valid: boolean; user?: UserClaims; error?: string } {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return { valid: false, error: "Malformed JWT token" };
    }

    const [header, payload, sig] = parts;
    const expectedSig = createHmac("sha256", this.secretKey)
      .update(`${header}.${payload}`)
      .digest("base64url");

    if (sig !== expectedSig) {
      return { valid: false, error: "Invalid signature" };
    }

    try {
      const claims = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf-8"),
      ) as UserClaims;
      if (claims.exp && nowSeconds >= claims.exp) {
        return { valid: false, error: "Token expired" };
      }
      if (requiredTeamId && claims.teamId !== requiredTeamId) {
        return {
          valid: false,
          error: `Tenant mismatch: expected ${requiredTeamId}, got ${claims.teamId}`,
        };
      }
      return { valid: true, user: claims };
    } catch {
      return { valid: false, error: "Invalid JSON payload" };
    }
  }

  buildSqlPredicate(user: UserClaims): {
    whereClause: string;
    params: (string | string[])[];
  } {
    return {
      whereClause: "tenant_id = ? AND access_groups && ?",
      params: [user.teamId, user.accessGroups],
    };
  }
}
