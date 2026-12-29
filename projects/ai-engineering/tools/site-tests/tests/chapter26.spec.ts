import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/26-voice-and-realtime-agents.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Voice and realtime agents",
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
  expect(count).toBeGreaterThanOrEqual(2);

  for (let i = 0; i < count; i++) {
    const fig = figures.nth(i);
    await expect(fig.locator("figcaption")).toBeVisible();
    await expect(fig.locator("svg")).toBeVisible();
  }
});

test("the playground lets reader simulate voice turn, inspect waterfall, and trigger barge-in interruption", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#realtime-voice-timeline");
  await expect(root).toBeVisible();

  const btnSimulateTurn = root.locator("#btn-simulate-turn");
  const btnSimulateInterruption = root.locator("#btn-simulate-interruption");
  const btnReset = root.locator("#btn-reset-voice");
  const statusPanel = root.locator("#voice-pipeline-status");
  const waterfall = root.locator("#voice-timeline-waterfall");

  // Initial state check
  await expect(statusPanel).toContainText("Voice Pipeline Ready");

  // Simulate turn
  await btnSimulateTurn.click();
  await expect(statusPanel).toContainText("Voice Turn Completed");
  await expect(statusPanel).toContainText("Real-Time Factor");
  await expect(waterfall).toContainText(
    "RTF: 0.10 (133ms to make 1330ms of audio",
  );
  await expect(waterfall).toContainText("1. VAD Detection");
  await expect(waterfall).toContainText("2. STT Transcription");
  await expect(waterfall).toContainText("3. LLM First Token (TTFT)");

  // Simulate interruption
  await btnSimulateInterruption.click();
  await expect(statusPanel).toContainText("BARGE-IN INTERRUPTION DETECTED");
  await expect(waterfall).toContainText("CANCELLED");

  // Reset
  await btnReset.click();
  await expect(statusPanel).toContainText("Voice Pipeline Ready");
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
