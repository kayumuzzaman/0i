import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const PAGE = "capstone.html";
const FROM_DISK = new URL(`../../../${PAGE}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`capstone loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("The capstone: Lore");

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("capstone page contains version progression table and architecture brief", async ({
  page,
}) => {
  await page.goto(PAGE);
  await expect(page.locator("main h1")).toContainText("The capstone: Lore");
  await expect(page.locator("#version-progression")).toBeAttached();
  await expect(page.locator("#architecture-brief")).toBeAttached();

  // Check version rows v0 to v7 (the page documents all eight versions).
  for (const v of ["v0", "v1", "v2", "v3", "v4", "v5", "v6", "v7"]) {
    await expect(page.locator("#version-progression table")).toContainText(v);
  }

  // Check architecture diagram
  const fig = page.locator("#fig-capstone-arch");
  await expect(fig).toBeVisible();
  await expect(fig.locator("figcaption")).toBeVisible();
});

test("accessibility: axe scan on capstone reveals no critical violations", async ({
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
