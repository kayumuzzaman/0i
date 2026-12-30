import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 38.2: JWT Auth & Team Tenant Isolation Filter", () => {
  const secret = "test-jwt-secret-key-42";
  const now = 100000;

  it("signs and validates JWT claims matching expected teamId", () => {
    const filter = new exMod.JwtTenantFilter(secret);
    const token = filter.signClaims({
      userId: "u-dev-1",
      teamId: "security",
      roles: ["auditor"],
      accessGroups: ["soc", "compliance"],
      exp: now + 3600,
    });

    const res = filter.decodeAndValidate(token, "security", now + 100);
    expect(res.valid).toBe(true);
    expect(res.user?.userId).toBe("u-dev-1");

    // Reject cross-tenant access attempt
    const tenantMismatch = filter.decodeAndValidate(
      token,
      "finance",
      now + 100,
    );
    expect(tenantMismatch.valid).toBe(false);
    expect(tenantMismatch.error).toContain("Tenant mismatch");

    // Reject expired
    const expired = filter.decodeAndValidate(token, "security", now + 4000);
    expect(expired.valid).toBe(false);
    expect(expired.error).toContain("Token expired");

    // A token that never says when it ends is refused too.
    for (const exp of [undefined, 0, null, "never"]) {
      const endless = filter.signClaims({
        userId: "u-dev-1",
        teamId: "security",
        exp,
      } as never);
      expect(filter.decodeAndValidate(endless, "security", now).valid).toBe(
        false,
      );
    }
  });

  it("builds parameterized SQL predicate with tenant isolation", () => {
    const filter = new exMod.JwtTenantFilter(secret);
    const predicate = filter.buildSqlPredicate({
      userId: "u-1",
      teamId: "platform",
      roles: ["eng"],
      accessGroups: ["infra", "sre"],
      exp: now + 3600,
    });

    expect(predicate.whereClause).toBe("tenant_id = ? AND access_groups && ?");
    expect(predicate.params[0]).toBe("platform");
    expect(predicate.params[1]).toEqual(["infra", "sre"]);
  });

  it("rejects a token whose header names another algorithm", () => {
    const filter = new exMod.JwtTenantFilter(secret);
    const b64 = (value: unknown) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const payload = b64({ userId: "u", teamId: "t", exp: 10 ** 10 });
    // A correct HMAC, but the header claims "none": the header is not to be trusted.
    const header = b64({ alg: "none", typ: "JWT" });
    const mac = createHmac("sha256", secret)
      .update(`${header}.${payload}`)
      .digest("base64url");
    expect(
      filter.decodeAndValidate(`${header}.${payload}.${mac}`, "t", 0).valid,
    ).toBe(false);
    expect(
      filter.decodeAndValidate(`${header}.${payload}.`, "t", 0).valid,
    ).toBe(false);
  });
});
