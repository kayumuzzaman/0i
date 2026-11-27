import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/17-workflows-and-agent-patterns.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Workflows and agent patterns");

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

test("the playground lets the reader switch patterns and step through execution", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#agent-patterns-playground");
  await expect(playground).toBeVisible();

  const trace = playground.locator("[data-ap-trace]");
  const status = playground.locator("[data-ap-status]");
  await expect(trace).toContainText("Step 1: Entity & Severity Extraction");
  await expect(status).toContainText("chaining pattern on incident KES-INC-001");

  // Changing the pattern actually re-renders the trace; a control-only check
  // could not catch a dead playground (S-I12).
  await playground.locator("#ap-pattern-routing").check();
  await expect(status).toContainText("routing pattern on incident KES-INC-001");
  const routed = await trace.innerText();
  await playground.locator("#ap-pattern-chaining").check();
  const chained = await trace.innerText();
  expect(routed).not.toBe(chained);

  await playground.locator("#ap-incident-select").selectOption("KES-INC-005");
  await expect(status).toContainText("pattern on incident KES-INC-005");

  await playground.locator("[data-ap-reset]").click();
  await expect(status).toContainText("chaining pattern on incident KES-INC-001");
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
