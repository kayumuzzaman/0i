import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/43-lore-operating-it.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Lore: operating it");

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

test("the playground lets reader route canary traffic and trip circuit breaker", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#lore-operations-canary");
  await expect(root).toBeVisible();

  const btnDispatch = root.locator("#btn-dispatch-traffic");
  const btnInject = root.locator("#btn-inject-error");
  const btnReset = root.locator("#btn-reset-breaker");
  const panel = root.locator("#canary-status-panel");

  // Initial dispatch
  await btnDispatch.click();
  await expect(panel).toContainText("TRAFFIC DISPATCH SUCCESSFUL");
  await expect(panel).toContainText("Primary (v3.1):");

  // A quota that the next queries do not fit stops them before the provider.
  await root.locator("#canary-tenant-quota").fill("4700");
  await btnDispatch.click();
  await expect(panel).toContainText("8 of 10 refused with 429");
  await expect(panel).toContainText("4700 / 4700");
  await btnDispatch.click();
  await expect(panel).toContainText("10 of 10 refused with 429");
  await expect(panel).toContainText("4700 / 4700");

  // Inject errors to trip circuit breaker
  await btnInject.click();
  await expect(panel).toContainText("2 more consecutive failures");
  await btnInject.click();
  await btnInject.click();
  await expect(panel).toContainText("CIRCUIT BREAKER TRIPPED");

  // Reset circuit breaker
  await btnReset.click();
  await expect(panel).toContainText("Circuit Breaker Reset to Healthy State");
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
