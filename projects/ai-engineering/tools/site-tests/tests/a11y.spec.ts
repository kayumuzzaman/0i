import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { pages } from "./pages";

const BLOCKING = new Set(["serious", "critical"]);

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    for (const path of pages()) {
      test(`axe: ${path}`, async ({ page }) => {
        await page.goto(path);
        const { violations } = await new AxeBuilder({ page }).analyze();
        const blocking = violations
          .filter((v) => BLOCKING.has(v.impact ?? ""))
          .map((v) => ({
            rule: v.id,
            impact: v.impact,
            help: v.help,
            targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
            summary: v.nodes[0]?.failureSummary,
          }));
        expect(blocking).toEqual([]);
      });
    }
  });
}

// The token pieces box scrolls once the text has about 150 tokens, so it must be keyboard-focusable.
test("axe: Chapter 4 tokenizer after pasting long text", async ({ page }) => {
  await page.goto("chapters/04-inside-an-llm.html");
  await page.evaluate(() => {
    const input = document.querySelector<HTMLTextAreaElement>("#tokenizer-input");
    if (!input) throw new Error("no tokenizer input");
    input.value = "Tokens are pieces of text. ".repeat(40);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const box = page.locator("[data-token-pieces]");
  expect(await box.locator("[data-token]").count()).toBeGreaterThan(150);
  expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => BLOCKING.has(v.impact ?? "")).map((v) => v.id)).toEqual([]);
  await expect(page.getByRole("region", { name: "Tokens" })).toHaveAttribute("tabindex", "0");
});
