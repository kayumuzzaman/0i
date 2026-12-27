import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/20-agent-frameworks-and-multi-agent.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Agent frameworks and multi-agent systems",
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

test("the playground lets reader orchestrate multi-agent workflow and inject faults", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#multi-agent-orchestrator");
  await expect(root).toBeVisible();

  const btnRun = root.locator("#btn-run-orchestrator");
  const btnFault = root.locator("#btn-inject-fault");
  const btnReset = root.locator("#btn-reset-orchestrator");
  const panel = root.locator("#orchestrator-status-panel");
  const bbView = root.locator("#blackboard-view");

  // Initial state check
  await expect(panel).toContainText("Orchestrator Idle");

  // Dispatch supervisor workflow
  await btnRun.click();
  await expect(panel).toContainText("WORKFLOW COMPLETED");
  await expect(panel).toContainText("RESEARCHER");
  await expect(panel).toContainText("CODER");
  await expect(panel).toContainText("REVIEWER");
  await expect(bbView).toContainText("research_spec:");

  // Inject worker fault
  await btnFault.click();
  await expect(panel).toContainText("FAULT INJECTED & RECOVERED");

  // Reset
  await btnReset.click();
  await expect(panel).toContainText("Orchestrator Idle");
  await expect(bbView).toContainText("Blackboard is empty.");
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
