import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 23.3: Domain Allowlist Validator", () => {
  const allowed = ["kestrel.internal", "docs.github.com"];

  it("permits allowed exact domains and subdomains", () => {
    expect(
      exMod.isAllowedUrl("https://kestrel.internal/dashboard", allowed),
    ).toBe(true);
    expect(
      exMod.isAllowedUrl("https://api.kestrel.internal/v1/health", allowed),
    ).toBe(true);
    expect(
      exMod.isAllowedUrl("https://docs.github.com/en/actions", allowed),
    ).toBe(true);
  });

  it("rejects unauthorized domains, credential URLs, and invalid protocols", () => {
    expect(exMod.isAllowedUrl("https://attacker.evil.com/phish", allowed)).toBe(
      false,
    );
    expect(
      exMod.isAllowedUrl("https://admin:secret@kestrel.internal/leak", allowed),
    ).toBe(false);
    expect(exMod.isAllowedUrl("javascript:alert(1)", allowed)).toBe(false);
    expect(exMod.isAllowedUrl("not-a-valid-url", allowed)).toBe(false);
  });

  it("rejects plain http, even on an allowed domain", () => {
    expect(exMod.isAllowedUrl("http://kestrel.internal/login", allowed)).toBe(
      false,
    );
  });
});
