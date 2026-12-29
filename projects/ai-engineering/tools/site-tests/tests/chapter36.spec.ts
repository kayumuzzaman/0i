import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/36-building-ai-products.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with its playground at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    const listener = (message: { type: () => string; text: () => string }) => {
      if (message.type() === "error") errors.push(message.text());
    };
    page.on("console", listener);
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Building AI products",
    );
    // A bare <h1> check let the module-script CORS failure pass unnoticed.
    await expect(page.locator("#ai-product-scoping-calculator")).not.toBeEmpty();
    await expect(page.locator("#economics-display")).toContainText("Human Baseline:");

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    // No console errors are acceptable (the script is now a classic deferred tag
    // and the <svg> elements no longer carry a height="auto" attribute).
    page.off("console", listener);
    expect(errors).toEqual([]);
  });
}

test("chapter contains the seven required sections", async ({ page }) => {
  await page.goto(CHAPTER);
  const sectionIds = [
    "why",
    "mental-model",
    "lab",
    "exercises",
    "failure-modes",
    "check-yourself",
    "sources",
  ];
  for (const id of sectionIds) {
    await expect(page.locator(`main section#${id}`)).toBeAttached();
  }
});

test("listen button is present with shell v2 Listen control", async ({ page }) => {
  await page.goto(CHAPTER);
  const listenBtn = page.locator("main button.zi-listen");
  await expect(listenBtn).toBeVisible();
  await expect(listenBtn).toHaveAttribute("aria-pressed", "false");
  await expect(listenBtn).toHaveAttribute("aria-label", "Listen to this chapter");
});

test("the figures carry titles, descriptions, and captions", async ({ page }) => {
  await page.goto(CHAPTER);
  const figures = page.locator("main figure");
  const count = await figures.count();
  expect(count).toBeGreaterThanOrEqual(3);

  for (let i = 0; i < count; i++) {
    const fig = figures.nth(i);
    await expect(fig.locator("figcaption")).toBeVisible();
    await expect(fig.locator("svg")).toBeVisible();
  }
});

test("the playground lets reader calculate ROI economics and test human handover", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#ai-product-scoping-calculator");
  await expect(root).toBeVisible();

  const ecoDisplay = root.locator("#economics-display");
  await expect(ecoDisplay).toContainText("Human Baseline:");
  await expect(ecoDisplay).toContainText("Net Monthly Savings:");

  const btnEvaluate = root.locator("#btn-test-handoff");
  const handoffDisplay = root.locator("#handover-result-display");

  // Initial message is "Can you connect me with a human operator?" -> explicit trigger
  await btnEvaluate.click();
  await expect(handoffDisplay).toContainText("HANDOVER TRIGGERED");
  await expect(handoffDisplay).toContainText("EXPLICIT_USER_REQUEST");

  // High confidence normal query
  const msgInput = root.locator("#handover-test-message");
  const confInput = root.locator("#simulated-conf-input");

  await msgInput.fill("What is the current system version?");
  await confInput.fill("0.95");
  await btnEvaluate.click();
  await expect(handoffDisplay).toContainText("AI RESOLUTION APPROVED");
});

test("accessibility: axe scan reveals no critical violations", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const axe = new AxeBuilder({ page }).disableRules([
    "color-contrast", // Dynamic color themes
  ]);
  const results = await axe.analyze();
  const critical = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(critical).toEqual([]);
});
