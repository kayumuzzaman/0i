import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/16-tools-and-function-calling.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Tools and function calling");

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

  for (let i = 0; i < count; i += 1) {
    const figure = figures.nth(i);
    await expect(figure.locator("figcaption")).toBeVisible();
    await expect(figure.locator("svg title")).toHaveCount(1);
    await expect(figure.locator("svg desc")).toHaveCount(1);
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

  await selectPythonTab(page);
  await expectLanguage(page, "py");
  await expect(pyCode).toBeVisible();
  await expect(tsCode).toBeHidden();
});

test("the playground lets reader step through the round trip", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#tool-call-playground");
  await expect(playground).toBeVisible();

  const progress = playground.locator(".step-progress");
  const content = playground.locator("#tc-step-content");
  await expect(progress).toContainText("Step 1 of 5: User Prompt");
  await expect(content).toContainText("What is the current status of issue KES-ISSUE-001?");

  const nextBtn = playground.locator("button#tc-next");
  await expect(nextBtn).toBeVisible();
  await nextBtn.click();
  await expect(progress).toContainText("Step 2 of 5: Model Generates Tool Call");
  await expect(content).toContainText("lookup_issue");

  // Switching scenarios resets the walk-through and changes the payload.
  await playground.locator("#tc-scenario-select").selectOption("parallel");
  await expect(progress).toContainText("Step 1 of 5: User Prompt");
  await expect(content).toContainText("Compare incident INC-101 and issue KES-002.");
  await expect(playground.locator("button#tc-prev")).toBeDisabled();
});

test("accessibility: axe scan reveals no critical violations", async ({ page }) => {
  await page.goto(CHAPTER);
  const axe = await new AxeBuilder({ page })
    .disableRules(["color-contrast"])
    .analyze();

  const criticalViolations = axe.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(criticalViolations).toEqual([]);
});
