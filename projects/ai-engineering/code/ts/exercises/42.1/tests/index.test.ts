import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 42.1: PII Token Scrubber", () => {
  it("scrubs phone numbers and social security numbers", () => {
    const scrubber = new exMod.PiiTokenScrubber();
    const raw =
      "Call 555-234-5678 or (800) 555-0199 for account with SSN 000-12-3456.";
    const scrubbed = scrubber.scrub(raw);

    expect(scrubbed).toContain("<REDACTED_PHONE>");
    expect(scrubbed).toContain("<REDACTED_SSN>");
    expect(scrubbed).not.toContain("555-234-5678");
    expect(scrubbed).not.toContain("000-12-3456");
  });

  it("leaves the rest of the text alone", () => {
    const scrubber = new exMod.PiiTokenScrubber();
    const raw =
      "Order 123456789012 shipped; SSN 000-12-3456, call 555.234.5678.";
    expect(scrubber.scrub(raw)).toBe(
      "Order 123456789012 shipped; SSN <REDACTED_SSN>, call <REDACTED_PHONE>.",
    );
  });
});
