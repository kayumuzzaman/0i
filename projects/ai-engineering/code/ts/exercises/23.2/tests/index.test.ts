import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 23.2: Action Approval Gate", () => {
  it("flags sensitive actions and buttons for approval", () => {
    expect(exMod.requiresApproval("submit", "button", "Send Form")).toBe(true);
    expect(exMod.requiresApproval("click", "button", "Confirm Payment")).toBe(
      true,
    );
    expect(exMod.requiresApproval("click", "button", "Delete Account")).toBe(
      true,
    );
  });

  it("permits benign navigation and read actions without approval", () => {
    expect(exMod.requiresApproval("navigate", "link", "Docs Overview")).toBe(
      false,
    );
    expect(exMod.requiresApproval("read", "heading", "User Profile")).toBe(
      false,
    );
    expect(exMod.requiresApproval("click", "tab", "Details Tab")).toBe(false);
  });
});
