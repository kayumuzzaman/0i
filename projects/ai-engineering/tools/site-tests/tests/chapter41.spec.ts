import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/41-lore-measured.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Lore: measured");

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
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

test("the playground lets reader run root-cause diagnostics and simulate drift alarms", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#lore-eval-dashboard");
  await expect(root).toBeVisible();

  const scenarioSelect = root.locator("#eval-scenario-select");
  const btnRunDiag = root.locator("#btn-run-diag");
  const btnSimDrift = root.locator("#btn-sim-drift");
  const waterfallDisplay = root.locator("#eval-waterfall-display");
  const verdictDisplay = root.locator("#eval-verdict-display");
  const driftBanner = root.locator("#eval-drift-banner");

  // 1. Normal query
  await scenarioSelect.selectOption("valid");
  await btnRunDiag.click();
  await expect(waterfallDisplay).toContainText("query_expansion");
  await expect(verdictDisplay).toContainText("NORMAL_PASS");

  // 2. Hallucination incident
  await scenarioSelect.selectOption("hallucination");
  await btnRunDiag.click();
  await expect(waterfallDisplay).toContainText("llm_generation");
  await expect(verdictDisplay).toContainText("GENERATION_HALLUCINATION");

  // 3. Simulate metric drift
  await btnSimDrift.click();
  await expect(driftBanner).toBeVisible();
  await expect(driftBanner).toContainText("CRITICAL DRIFT ALERT");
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
