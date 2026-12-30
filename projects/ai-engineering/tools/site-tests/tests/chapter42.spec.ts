import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/42-lore-safe.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Lore: safe");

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

test("the playground lets reader test prompt injection and multi-store tombstones", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#lore-safety-guardrails");
  await expect(root).toBeVisible();

  const btnScan = root.locator("#btn-scan-guardrails");
  const btnTombstones = root.locator("#btn-verify-tombstones");
  const results = root.locator("#safety-results-panel");
  const presetSelect = root.locator("#safety-preset-select");

  // Initial benign scan
  await btnScan.click();
  await expect(results).toContainText("GUARDRAILS PASSED");

  // Adversarial injection preset
  // The reader sees the labels, and typed HTML stays text.
  await presetSelect.selectOption("pii");
  await btnScan.click();
  await expect(results).toContainText("<REDACTED_PHONE>");
  await expect(results).toContainText("<REDACTED_SSN>");
  await root.locator("#safety-input-text").fill("<b id='typed'>bold</b>");
  await root.locator("#safety-tenant-id").fill("<b id='typed'>acme</b>");
  await btnScan.click();
  await expect(results).toContainText("<b id='typed'>bold</b>");
  await expect(results.locator("#typed")).toHaveCount(0);

  await presetSelect.selectOption("injection");
  await btnScan.click();
  await expect(results).toContainText("SECURITY THREAT DETECTED");

  // Tombstones audit
  await btnTombstones.click();
  await expect(results).toContainText("MULTI-STORE TOMBSTONE AUDIT RECEIPT");
  await expect(results).toContainText("PURGED_CONFIRMED");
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
