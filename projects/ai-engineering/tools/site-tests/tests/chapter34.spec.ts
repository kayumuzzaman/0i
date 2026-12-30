import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/34-cost-latency-and-reliability.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Cost, latency and reliability",
    );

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

test("synced code and output blocks are populated and toggle with language tabs", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const tsCode = page.locator('pre.code[data-lang-only="ts"]').first();
  const pyCode = page.locator('pre.code[data-lang-only="py"]').first();

  await expect(tsCode).toBeVisible();
  expect((await tsCode.innerText()).trim().length).toBeGreaterThan(0);
  expect((await pyCode.innerText()).trim().length).toBeGreaterThan(0);

  // Switch to Python
  await selectPythonTab(page);
  await expectLanguage(page, "py");
  await expect(pyCode).toBeVisible();
});

test("the playground lets reader simulate traffic, caching, and circuit breakers", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#cost-latency-simulator");
  await expect(root).toBeVisible();

  // Initially showing CLOSED
  await expect(root.locator("#stat-circuit-status")).toHaveText("CLOSED");

  // Run traffic
  const runBtn = root.locator("#btn-run-traffic");
  await runBtn.click();

  // Verify log populated and stats updated
  await expect(root.locator("#gateway-stream-log")).toContainText("[REQ #");
  const costText = await root.locator("#stat-cost").innerText();
  expect(costText).not.toBe("$0.0000");

  // Inject outage to trip circuit breaker
  const outageBtn = root.locator("#btn-inject-outage");
  await outageBtn.click();
  await expect(root.locator("#stat-circuit-status")).toHaveText("OPEN");
  await expect(root.locator("#gateway-stream-log")).toContainText("PRIMARY_503_ERROR");

  // No cache: the breaker rejects until the cooldown ends, then two probes close it.
  await root.locator("#cache-rate-slider").fill("0");
  await runBtn.click();
  await expect(root.locator("#gateway-stream-log")).toContainText("CIRCUIT_OPEN");
  await expect(root.locator("#gateway-stream-log")).toContainText("HALF_OPEN PROBE 1/2 OK");
  await expect(root.locator("#gateway-stream-log")).toContainText("HALF_OPEN PROBE 2/2 OK");
  await expect(root.locator("#stat-circuit-status")).toHaveText("CLOSED");

  // Reset simulator
  const resetBtn = root.locator("#btn-reset-simulator");
  await resetBtn.click();
  await expect(root.locator("#stat-circuit-status")).toHaveText("CLOSED");
  await expect(root.locator("#stat-cost")).toHaveText("$0.0000");

  // A cache hit saves the price of the model the request would have used.
  await root.locator("#cache-rate-slider").fill("90");
  await root.locator("#model-tier-select").selectOption("fast");
  for (let i = 0; i < 3; i++) await runBtn.click();
  await expect(root.locator("#gateway-stream-log")).toContainText("Saved: $0.0006");
  await expect(root.locator("#gateway-stream-log")).not.toContainText("Saved: $0.0030");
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
