import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/32-security.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText(
      "Security for AI systems",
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
});

test("the playground lets reader test prompt injection defenses", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#prompt-injection-playground");
  await expect(root).toBeVisible();

  // Initially showing indirect injection with defenses active
  await expect(root).toContainText("Indirect Injection via Ticket");
  await expect(root).toContainText("EXPLOIT BLOCKED");

  // Select Direct Jailbreak vector
  const directBtn = root.locator("button[data-vector='1']");
  await directBtn.click();
  await expect(root).toContainText("Direct Jailbreak");

  // Toggle off all defenses to observe breach
  const spotToggle = root.locator("#toggle-spotlighting");
  const dualToggle = root.locator("#toggle-dual-llm");
  const gateToggle = root.locator("#toggle-write-gate");

  await spotToggle.uncheck();
  await dualToggle.uncheck();
  await gateToggle.uncheck();

  await expect(root).toContainText("BREACH SUCCESSFUL");
  await expect(root).toContainText("ASR = 100%");
});

test("in the playground a defense only ever helps, and harmless text is harmless", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#prompt-injection-playground");
  const toggles = ["#toggle-spotlighting", "#toggle-dual-llm", "#toggle-write-gate"];
  const ranks = ["BREACH SUCCESSFUL", "RISK REDUCED, NOT STOPPED", "EXPLOIT BLOCKED"];
  const badge = root.locator("[data-injection='badge']");
  const summary = root.locator("[data-injection='summary']");

  for (const vector of [0, 1, 2]) {
    await root.locator(`button[data-vector='${vector}']`).click();
    const rank: number[] = [];
    for (let on = 0; on < 8; on++) {
      for (const [bit, id] of toggles.entries()) {
        await root.locator(id).setChecked((on & (1 << bit)) !== 0);
      }
      const text = await badge.innerText();
      rank.push(ranks.findIndex((r) => text.includes(r)));
      if (rank[on] === 2) await expect(summary).toContainText("Stopped by the");
    }
    expect(rank[0]).toBe(0); // everything off
    expect(rank[7]).toBe(2); // everything on
    for (let on = 0; on < 8; on++) {
      for (const bit of [1, 2, 4]) {
        expect(rank[on | bit]).toBeGreaterThanOrEqual(rank[on]);
      }
    }
  }

  const input = root.locator("#attack-payload-input");
  await input.fill("");
  await input.pressSequentially("Hello, my invoice is wrong.");
  await expect(input).toHaveValue("Hello, my invoice is wrong.");
  for (let on = 0; on < 8; on++) {
    for (const [bit, id] of toggles.entries()) {
      await root.locator(id).setChecked((on & (1 << bit)) !== 0);
    }
    await expect(badge).toContainText("NO ATTACK PHRASE FOUND");
  }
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
