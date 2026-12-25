import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 22.3: Ephemeral Credential Manager", () => {
  it("allows valid SELECT on scoped table before expiration", () => {
    const manager = new ex.EphemeralCredentialManager();
    const token = manager.issueToken({
      role: "read_only",
      allowedTables: ["incidents", "telemetry"],
      expiresAtMs: 1000,
    });

    const res = manager.validateQuery(token, "SELECT * FROM incidents", 500);
    expect(res.allowed).toBe(true);
  });

  it("denies access to tables outside scope", () => {
    const manager = new ex.EphemeralCredentialManager();
    const token = manager.issueToken({
      role: "read_only",
      allowedTables: ["incidents"],
      expiresAtMs: 1000,
    });

    const res = manager.validateQuery(
      token,
      "SELECT * FROM users_credentials",
      500,
    );
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("denied by token scope");
  });

  it("denies non-SELECT queries under read_only role", () => {
    const manager = new ex.EphemeralCredentialManager();
    const token = manager.issueToken({
      role: "read_only",
      allowedTables: ["incidents"],
      expiresAtMs: 1000,
    });

    const res = manager.validateQuery(
      token,
      "DELETE FROM incidents WHERE id = 1",
      500,
    );
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("permits only SELECT");
  });

  it("denies query when token has expired", () => {
    const manager = new ex.EphemeralCredentialManager();
    const token = manager.issueToken({
      role: "read_only",
      allowedTables: ["incidents"],
      expiresAtMs: 1000,
    });

    const res = manager.validateQuery(token, "SELECT * FROM incidents", 1001);
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe("Token expired");
  });

  it("issues random tokens and stores only their hash", () => {
    const manager = new ex.EphemeralCredentialManager();
    const issue = () =>
      manager.issueToken({
        role: "read_only",
        allowedTables: ["incidents"],
        expiresAtMs: 1000,
      });

    const [first, second] = [issue(), issue()];
    expect(first).not.toBe(second);
    // 32 bytes are 43 characters of base64url.
    expect(first.length).toBeGreaterThanOrEqual(43);
    expect(inspect(manager, { depth: 10 })).not.toContain(first);
  });
});
