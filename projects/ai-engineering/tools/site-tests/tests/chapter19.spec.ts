import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/19-langgraph.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("LangGraph: agents as graphs");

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

test("the playground lets reader inspect checkpoints and fork execution", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#graph-timetravel-playground");
  await expect(playground).toBeVisible();

  const checkpoints = playground.locator(".timeline-tab");
  expect(await checkpoints.count()).toBeGreaterThan(1);
  const body = playground.locator(".checkpoint-body");
  const before = await body.innerText();

  // Selecting a checkpoint changes the displayed state snapshot.
  await checkpoints.nth(0).click();
  await expect(body).not.toHaveText(before);

  // Forking an earlier checkpoint changes the active branch and the node shown.
  const forkApprove = playground.locator("button#tt-fork-approve");
  await expect(forkApprove).toBeVisible();
  await forkApprove.click();
  await expect(playground.locator(".graph-visual")).toContainText("3. executeRefund");
  await expect(playground.locator(".timeline-tab.active")).toContainText("cp-3");

  await playground.locator("button#tt-fork-reject").click();
  await expect(playground.locator(".graph-visual")).toContainText("3. rejectRefund");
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
