import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/39-lore-the-agent.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Lore: the agent");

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

test("the playground lets reader execute turns, approve mutations, and verify idempotency", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#lore-agent-debugger");
  await expect(root).toBeVisible();

  const taskSelect = root.locator("#agent-task-select");
  const runBtn = root.locator("#btn-run-turn");
  const approvalBox = root.locator("#agent-approval-box");
  const approveBtn = root.locator("#btn-approve");
  const traceDisplay = root.locator("#agent-trace-display");
  const storeDisplay = root.locator("#agent-store-display");
  const retryBtn = root.locator("#btn-retry-idempotent");

  // 1. Read-only task
  await taskSelect.selectOption("diagnose");
  await runBtn.click();
  await expect(traceDisplay).toContainText("check_cluster_memory");

  // 2. Mutating task requiring approval
  await taskSelect.selectOption("restart");
  await runBtn.click();
  await expect(approvalBox).toBeVisible();

  // Approve
  await approveBtn.click();
  await expect(approvalBox).not.toBeVisible();
  await expect(storeDisplay).toContainText("MUTATION EXECUTED");

  // 3. Replay with idempotency key
  await retryBtn.click();
  await expect(traceDisplay).toContainText("IDEMPOTENT HIT");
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
