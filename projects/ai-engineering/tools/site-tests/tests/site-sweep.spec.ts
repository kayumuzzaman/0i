import { expect, test } from "./fixtures";
import { pages } from "./pages";

// The per-page "loads from disk" tests only asserted the <h1>, so a broken
// script or a console error on any M6–M14 page went unnoticed (S-I1, S-I4).
// The HTML fixes are applied, so this sweep requires a silent console.
test("no unexpected console errors on any page (http)", async ({ page }) => {
  test.setTimeout(180_000);
  for (const path of pages()) {
    const errors: string[] = [];
    const listener = (message: { type: () => string; text: () => string }) => {
      if (message.type() === "error") errors.push(message.text());
    };
    page.on("console", listener);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    page.off("console", listener);
    expect(errors, `${path} logged console errors`).toEqual([]);
  }
});
