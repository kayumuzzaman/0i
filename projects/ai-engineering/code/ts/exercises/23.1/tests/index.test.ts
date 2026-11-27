import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 23.1: A11y Tree Finder", () => {
  const elements: ExModule.A11yElement[] = [
    { id: "e1", role: "heading", name: "Billing Dashboard" },
    { id: "e2", role: "button", name: "Download Invoice PDF" },
    { id: "e3", role: "textbox", name: "Cardholder Name" },
  ];

  it("finds element matching role and name substring", () => {
    const el = exMod.findAccessibleElement(elements, "button", "Invoice");
    expect(el?.id).toBe("e2");
  });

  it("returns undefined when role or name do not match", () => {
    expect(
      exMod.findAccessibleElement(elements, "textbox", "Nonexistent"),
    ).toBeUndefined();
    expect(
      exMod.findAccessibleElement(elements, "link", "Billing Dashboard"),
    ).toBeUndefined();
  });
});
