import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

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

test("the playground lets reader redact PII, evaluate bias, and cascade deletion", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#privacy-audit-explorer");
  await expect(root).toBeVisible();

  const btnScanPii = root.locator("#btn-scan-pii");
  const btnEvalBias = root.locator("#btn-eval-bias");
  const btnForgetUser = root.locator("#btn-forget-user");
  const redactedDisplay = root.locator("#privacy-redacted-display");
  const auditDisplay = root.locator("#privacy-audit-display");

  // 1. Scan PII
  await btnScanPii.click();
  await expect(redactedDisplay).toContainText("<REDACTED_EMAIL>");
  await expect(redactedDisplay).toContainText("<REDACTED_API_KEY>");
  await expect(auditDisplay).toContainText("PII Scan Complete");

  // 2. Evaluate Counterfactual Bias: a changed pair fails, and so does a low ratio (S-I16).
  await btnEvalBias.click();
  await expect(auditDisplay).toContainText("PASSED_COMPLIANT");
  await expect(auditDisplay).toContainText("Disparate Impact Ratio");
  await expect(auditDisplay).toContainText("EXAMPLE");

  const auditData = root.locator("#fairness-data-select");
  await auditData.selectOption("cancel");
  await btnEvalBias.click();
  await expect(auditDisplay).toContainText("FLAGGED_BIAS_VIOLATION");
  await expect(auditDisplay).toContainText("even though the ratio holds");

  await auditData.selectOption("unequal");
  const slider = root.locator("#fairness-ratio-slider");
  await slider.fill("0.95");
  await expect(root.locator("#fairness-val")).toHaveText("0.95");
  await btnEvalBias.click();
  await expect(auditDisplay).toContainText("FLAGGED_BIAS_VIOLATION");
  await expect(auditDisplay).toContainText("flagged for adverse-impact review");

  // 3. Cascade Forget User: sample output is labelled as simulated, not claimed
  // to be a real deletion across live stores.
  await btnForgetUser.click();
  await expect(auditDisplay).toContainText("Cascading Deletion Executed");
  await expect(auditDisplay).toContainText("SIMULATED");
  await expect(auditDisplay).toContainText("not a real deletion across live stores");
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
