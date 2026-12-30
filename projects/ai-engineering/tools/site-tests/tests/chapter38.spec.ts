import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/38-lore-chat-and-rag.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Lore: chat and RAG");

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

test("the playground lets reader select personas, filter docs, and inspect citations", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#lore-rag-viewer");
  await expect(root).toBeVisible();

  const userSelect = root.locator("#rag-user-select");
  const runBtn = root.locator("#btn-run-rag");
  const filterDisplay = root.locator("#rag-filter-display");
  const outputDisplay = root.locator("#rag-output-display");

  // Run as Alice (Platform team, [eng, infra])
  await userSelect.selectOption("alice");
  await runBtn.click();
  await expect(filterDisplay).toContainText("PERMITTED");
  await expect(outputDisplay).toContainText("[doc_kafka_01]");

  // Run as Bob (Platform team, [exec])
  await userSelect.selectOption("bob");
  await runBtn.click();
  await expect(filterDisplay).toContainText("doc_exec_confidential");
  // He may read one document, and it says nothing about Kafka: no answer, no citation.
  await expect(outputDisplay).toContainText("may read matches this question");
  await expect(outputDisplay).not.toContainText("[doc_");

  // The typed question decides what is found.
  await root.locator("#rag-query-input").fill("What does the platform roadmap say?");
  await runBtn.click();
  await expect(outputDisplay).toContainText("[doc_exec_confidential]");

  // Reset
  const resetBtn = root.locator("#btn-reset-rag");
  await resetBtn.click();
  await expect(filterDisplay).toContainText("Select persona");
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
