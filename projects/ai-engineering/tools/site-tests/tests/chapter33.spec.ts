import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/33-privacy-governance-and-compliance.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Privacy, governance and compliance",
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

// The rewrite replaced the old privacy explorer widget with worked examples in both
// languages, so this checks the synced code and two of the recorded outputs instead.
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
});

test("the recorded outputs show the pair count failing a model the ratio passes, and an incomplete deletion", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  await expect(page.locator("#examples-33-fairness-ts")).toContainText(
    /offsetting\s+urgent A 67%\s+B 67%\s+ratio 1\.00\s+changed pairs 2\s+FAIL/,
  );
  const receipt = page.locator("#examples-33-deletion-forget-2-ts");
  await expect(receipt).toContainText("provider.logs");
  await expect(receipt).toContainText("expires by 2027-01-19");
  await expect(receipt).toContainText("complete: false; raw user id in receipt: false");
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
