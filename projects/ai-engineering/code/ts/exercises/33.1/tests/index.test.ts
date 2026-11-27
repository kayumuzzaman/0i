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
});
