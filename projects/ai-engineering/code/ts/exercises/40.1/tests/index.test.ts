import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 40.1: OAuth Scoped Token Exchange", () => {
  it("exchanges credentials for token and validates scope permissions", () => {
    const oauth = new exMod.OAuthTokenExchange();
    oauth.registerClient("app-slack", "secret-slack-123", [
      "tools:read",
      "tools:post",
    ]);

    const now = 50000;
    const tokenData = oauth.exchangeToken(
      "app-slack",
      "secret-slack-123",
      "tools:read",
      3600,
      now,
    );
    expect(tokenData.expiresIn).toBe(3600);

    // Valid check
    const valid = oauth.validateToken(
      tokenData.accessToken,
      "tools:read",
      now + 100,
    );
    expect(valid.valid).toBe(true);
    expect(valid.clientId).toBe("app-slack");

    // Lacks scope
    const lacks = oauth.validateToken(
      tokenData.accessToken,
      "tools:admin",
      now + 100,
    );
    expect(lacks.valid).toBe(false);
    expect(lacks.error).toContain("Insufficient scope");

    // Expired
    const expired = oauth.validateToken(
      tokenData.accessToken,
      "tools:read",
      now + 4000,
    );
    expect(expired.valid).toBe(false);
    expect(expired.error).toContain("Token expired");

    // A token that was never issued
    const unknown = oauth.validateToken("mcp_oauth_guess", "tools:read", now);
    expect(unknown.valid).toBe(false);
  });

  it("issues random tokens and stores only their hash", () => {
    const oauth = new exMod.OAuthTokenExchange();
    oauth.registerClient("app-slack", "secret-slack-123", ["tools:read"]);
    const issue = () =>
      oauth.exchangeToken("app-slack", "secret-slack-123", "tools:read", 60, 1)
        .accessToken;

    // Same client, same scope, same second: still two different tokens.
    const [first, second] = [issue(), issue()];
    expect(first).not.toBe(second);
    // 32 bytes are 43 characters of base64url.
    expect(first.length).toBeGreaterThanOrEqual(43);

    expect(inspect(oauth, { depth: 10 })).not.toContain(first);
    expect(oauth.validateToken(first, "tools:read", 2).valid).toBe(true);
    expect(oauth.validateToken(second, "tools:read", 2).valid).toBe(true);
  });

  it("refuses an unknown client, a wrong secret and a wider scope", () => {
    const oauth = new exMod.OAuthTokenExchange();
    oauth.registerClient("reader", "reader-secret", ["tools:read"]);
    const exchange = (id: string, secret: string, scope: string) => () =>
      oauth.exchangeToken(id, secret, scope, 60, 1);
    expect(exchange("nobody", "reader-secret", "tools:read")).toThrow();
    expect(exchange("reader", "wrong-secret", "tools:read")).toThrow();
    // A subset, not an overlap: one allowed scope does not carry the other.
    expect(
      exchange("reader", "reader-secret", "tools:read tools:execute"),
    ).toThrow();
    const issued = exchange("reader", "reader-secret", "tools:read")();
    expect(oauth.validateToken(issued.accessToken, "tools:read", 2).valid).toBe(
      true,
    );
  });
});
