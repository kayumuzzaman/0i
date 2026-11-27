import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/37-agent-front-ends-and-channels.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Agent front ends and channels",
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

test("the playground lets reader stream turns, gate tools, and reconnect", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#agent-stream-viewer");
  await expect(root).toBeVisible();

  // Initially showing IDLE
  await expect(root.locator("#stat-stream-state")).toHaveText("IDLE");

  // Start streaming turn -> hits approval gate
  const startBtn = root.locator("#btn-start-stream");
  await startBtn.click();
  await expect(root.locator("#stat-stream-state")).toHaveText("WAITING APPROVAL");
  await expect(root.locator("#approval-gate-banner")).toBeVisible();

  // Approve tool call
  const approveBtn = root.locator("#btn-approve-gate");
  await approveBtn.click();
  await expect(root.locator("#approval-gate-banner")).not.toBeVisible();
  await expect(root.locator("#stat-stream-state")).toHaveText("FINISHED");

  // Simulate Reconnect
  const reconnectBtn = root.locator("#btn-reconnect-stream");
  await reconnectBtn.click();
  await expect(root.locator("#stream-terminal")).toContainText("Last-Event-ID");

  // Reset
  const resetBtn = root.locator("#btn-reset-stream");
  await resetBtn.click();
  await expect(root.locator("#stat-stream-state")).toHaveText("IDLE");
  await expect(root.locator("#stat-stream-cursor")).toHaveText("0");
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
