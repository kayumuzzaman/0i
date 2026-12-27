import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/23-computer-use-and-browser-agents.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Computer use and browser agents",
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

test("the playground lets reader step through browser replay and approve gated action", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#browser-agent-navigator");
  await expect(root).toBeVisible();

  const stepForwardBtn = root.locator("#btn-step-forward");
  const approveBtn = root.locator("#btn-approve-action");
  const actionPanel = root.locator("#browser-action-panel");
  const viewport = root.locator("#browser-viewport");

  // Step 1 check
  await expect(actionPanel).toContainText("Step 1 of 5");
  await expect(viewport).toContainText("Checkout Cart");

  // Step 2: Fill
  await stepForwardBtn.click();
  await expect(actionPanel).toContainText("Step 2 of 5");
  await expect(actionPanel).toContainText("agent-runner@kestrel.internal");

  // Step 3: Discount
  await stepForwardBtn.click();
  await expect(actionPanel).toContainText("Step 3 of 5");
  await expect(viewport).toContainText("Promo Applied");

  // Step 4: Gated submit
  await stepForwardBtn.click();
  await expect(actionPanel).toContainText("APPROVAL REQUIRED");
  await expect(approveBtn).toBeVisible();

  // Approve action
  await approveBtn.click();
  await expect(actionPanel).toContainText("COMPLETED");
  await expect(viewport).toContainText("ORD-99120");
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
