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
});
