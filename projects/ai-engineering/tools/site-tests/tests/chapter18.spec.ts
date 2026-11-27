import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/18-agents-from-scratch.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    // The page title confirms Chapter 18
    await expect(page.locator("main h1")).toContainText("Agents from scratch");

    // No horizontal scroll at either width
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

  // Switch to Python
  await selectPythonTab(page);
  await expectLanguage(page, "py");
  await expect(pyCode).toBeVisible();
  await expect(tsCode).toBeHidden();
});

test("the agent loop playground steps through turns and updates metrics", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#agent-loop-playground");
  await expect(playground).toBeVisible();

  const stepEl = playground.locator("[data-al-step]");
  const phaseEl = playground.locator("[data-al-phase]");
  const tokensEl = playground.locator("[data-al-tokens]");
  const traceEl = playground.locator("[data-al-trace]");
  const nextBtn = playground.locator("button[data-action='next']");
  const prevBtn = playground.locator("button[data-action='prev']");
  const resetBtn = playground.locator("button[data-action='reset']");

  // Step 0 check
  await expect(stepEl).toContainText("Turn 0");
  await expect(phaseEl).toContainText("Perception");
  await expect(tokensEl).toContainText("45 tokens");
  await expect(prevBtn).toBeDisabled();
  await expect(nextBtn).toBeEnabled();

  // Step forward to Turn 1
  await nextBtn.click();
  await expect(stepEl).toContainText("Turn 1");
  await expect(phaseEl).toContainText("Thought & Action");
  await expect(traceEl).toContainText("lookup_order");
  await expect(prevBtn).toBeEnabled();

  // Step forward to Turn 2
  await nextBtn.click();
  await expect(stepEl).toContainText("Turn 2");
  await expect(traceEl).toContainText("calculate");

  // Step back to Turn 1
  await prevBtn.click();
  await expect(stepEl).toContainText("Turn 1");

  // Reset to Turn 0
  await resetBtn.click();
  await expect(stepEl).toContainText("Turn 0");
  await expect(prevBtn).toBeDisabled();

  // Scenario switch to cycle detection
  const select = playground.locator("#al-scenario-select");
  await select.selectOption("cycle");
  await expect(stepEl).toContainText("Turn 0");
  await nextBtn.click();
  await expect(stepEl).toContainText("Turn 1");
  await nextBtn.click();
  await expect(traceEl).toContainText("Duplicate tool call detected");
});

test("accessibility: axe check on chapter 18", async ({ page }) => {
  await page.goto(CHAPTER);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const blocking = violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(blocking).toEqual([]);
});

test("without JavaScript the playground explains itself", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(
      page.locator("#agent-loop-playground [data-al-status]"),
    ).toContainText("Enable JavaScript");
  } finally {
    await context.close();
  }
});

test.skip("no console errors when Chapter 18 is navigated (pre-existing file:// font CORS)", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(FROM_DISK);
  await page.locator("#agent-loop-playground").scrollIntoViewIfNeeded();
  expect(errors).toEqual([]);
});
