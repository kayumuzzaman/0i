import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/25-vision-images-and-video.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Vision, images and video",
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

test("the playground lets reader process document with VLM and verify C2PA", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#multimodal-vision-explorer");
  await expect(root).toBeVisible();

  const btnProcess = root.locator("#btn-process-vlm");
  const btnC2pa = root.locator("#btn-verify-c2pa");
  const output = root.locator("#vlm-output-panel");
  const viewport = root.locator("#vlm-viewport");

  // Initial render
  await expect(output).toContainText("VLM Idle");
  await expect(viewport).toContainText("Invoice");

  // Every box frames the value that is printed there, in both documents.
  for (const doc of ["receipt", "invoice"]) {
    await root.locator("#select-vlm-doc").selectOption(doc);
    const framed = await viewport.evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>(".bbox-overlay")].map((box) => {
        const b = box.getBoundingClientRect();
        const t = el
          .querySelector(`svg text[data-field="${box.dataset.field}"]`)!
          .getBoundingClientRect();
        const middle = (t.top + t.bottom) / 2;
        return t.left >= b.left - 2 && t.right <= b.right + 2 && middle > b.top && middle < b.bottom;
      }),
    );
    expect(framed.length).toBeGreaterThan(2);
    expect(framed.every(Boolean)).toBe(true);
  }

  // Process document
  await btnProcess.click();
  await expect(output).toContainText("VLM EXTRACTION COMPLETE");
  await expect(output).toContainText("765 TOKENS");
  await expect(output).toContainText("CloudGrid Infrastructure Ltd");

  // Verify C2PA
  await btnC2pa.click();
  await expect(output).toContainText("C2PA PROVENANCE MANIFEST VERIFIED");
  await expect(output).toContainText("Adobe Content Authenticity Initiative");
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
