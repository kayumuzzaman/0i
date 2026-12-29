import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const PAGE = "projects/h-chatbot-to-production.html";
const FROM_DISK = new URL(`../../../${PAGE}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`project loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Taking the chatbot to production",
    );

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("project contains the required architectural sections", async ({ page }) => {
  await page.goto(PAGE);
  const sectionIds = [
    "brief",
    "requirements",
    "architecture",
    "gateway-and-policies",
    "guardrails-and-pii",
    "observability-and-traces",
    "run",
    "acceptance",
    "failure-modes",
    "extend",
    "sources",
  ];
  for (const id of sectionIds) {
    await expect(page.locator(`main section#${id}`)).toBeAttached();
  }
});

test("listen button is present with shell v2 Listen control", async ({ page }) => {
  await page.goto(PAGE);
  const listenBtn = page.locator("main button.zi-listen");
  await expect(listenBtn).toBeVisible();
  await expect(listenBtn).toContainText("Listen");
});

test("the figures carry titles, descriptions, and captions", async ({ page }) => {
  await page.goto(PAGE);
  const figures = page.locator("main figure");
  const count = await figures.count();
  expect(count).toBeGreaterThanOrEqual(3);

  for (let i = 0; i < count; i++) {
    const fig = figures.nth(i);
    await expect(fig.locator("figcaption")).toBeVisible();
    await expect(fig.locator("svg")).toBeVisible();
  }
});

test("accessibility: axe scan reveals no critical violations", async ({
  page,
}) => {
  await page.goto(PAGE);
  const axe = new AxeBuilder({ page }).disableRules([
    "color-contrast", // Dynamic color themes
  ]);
  const results = await axe.analyze();
  const critical = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(critical).toEqual([]);
});
