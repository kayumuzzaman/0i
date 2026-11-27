import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 25.3: C2PA Manifest Inspector", () => {
  it("approves valid cryptographic C2PA manifests", () => {
    const valid = exMod.validateC2paManifest({
      claimGenerator: "Adobe Content Authenticity Initiative",
      signatureValid: true,
      signedAt: "2026-11-20T14:30:00Z",
    });
    expect(valid).toBe(true);
  });

  it("rejects invalid signatures, empty generators, or bad timestamps", () => {
    expect(
      exMod.validateC2paManifest({
        claimGenerator: "Adobe CAI",
        signatureValid: false, // Invalid signature
        signedAt: "2026-11-20T14:30:00Z",
      }),
    ).toBe(false);

    expect(
      exMod.validateC2paManifest({
        claimGenerator: "", // Missing generator
        signatureValid: true,
        signedAt: "2026-11-20T14:30:00Z",
      }),
    ).toBe(false);

    expect(
      exMod.validateC2paManifest({
        claimGenerator: "Adobe CAI",
        signatureValid: true,
        signedAt: "invalid-timestamp",
      }),
    ).toBe(false);
  });
});
