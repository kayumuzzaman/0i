import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 33.1: PII Masking Filter", () => {
  it("replaces sensitive tokens with semantic redaction tags", () => {
    const masker = new exMod.PiiMasker();
    const raw =
      "Reach Alice at alice@corp.com or 555-234-5678. Admin token: sk-live-abcdef1234567890.";
    const masked = masker.mask(raw);

    expect(masked).toContain("<REDACTED_EMAIL>");
    expect(masked).toContain("<REDACTED_PHONE>");
    expect(masked).toContain("<REDACTED_API_KEY>");
    expect(masked).not.toContain("alice@corp.com");
    expect(masked).not.toContain("555-234-5678");
  });

  it("masks both kinds of GitHub token", () => {
    const masker = new exMod.PiiMasker();
    for (const token of [
      `ghp_${"a1".repeat(18)}`,
      `github_pat_${"A1".repeat(11)}_${"b2".repeat(29)}`,
    ]) {
      expect(masker.mask(`Token ${token} leaked.`)).toBe(
        "Token <REDACTED_API_KEY> leaked.",
      );
    }
  });
});
