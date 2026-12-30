/**
 * Exercise 38.2 Solution: JWT Auth & Team Tenant Isolation Filter
 */
import { createHmac, timingSafeEqual } from "node:crypto";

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

    // Compare in constant time, so the time taken says nothing about the right bytes.
    const given = Buffer.from(sig);
    const wanted = Buffer.from(expectedSig);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      return { valid: false, error: "Invalid signature" };
    }
    // Trust only the algorithm this service signs with: never "none", never another.
    try {
      const head = JSON.parse(
        Buffer.from(header, "base64url").toString("utf-8"),
      );
      if (head.alg !== "HS256") {
        return { valid: false, error: "Unexpected algorithm" };
      }
    } catch {
      return { valid: false, error: "Malformed JWT token" };
    }

    try {
      const claims = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf-8"),
      ) as UserClaims;
      // A token that does not say when it ends would work for ever, so it is refused.
      if (typeof claims.exp !== "number" || nowSeconds >= claims.exp) {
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
