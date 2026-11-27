import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import { expectLanguage, selectTypeScriptTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/05-sampling-and-the-context-window.html";
const PY_TAB = '.zi-code-tabs [role="tab"][data-lang="py"]';
const TS_TAB = '.zi-code-tabs [role="tab"][data-lang="ts"]';

test("the tablist implements the WAI-ARIA keyboard pattern", async ({ page }) => {
  await page.goto(CHAPTER);
  const firstTab = page.locator(TS_TAB).first();
  await expect(firstTab).toBeVisible();
  await expect(firstTab).toHaveAttribute("aria-selected", "true");
  await expect(firstTab).toHaveAttribute("tabindex", "0");
  await expect(page.locator(PY_TAB).first()).toHaveAttribute("tabindex", "-1");

  await firstTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(PY_TAB).first()).toBeFocused();
  await expect(page.locator(PY_TAB).first()).toHaveAttribute("aria-selected", "true");
  await expect(firstTab).toHaveAttribute("tabindex", "-1");

  await page.keyboard.press("End");
  await expect(page.locator(PY_TAB).first()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page.locator(TS_TAB).first()).toBeFocused();
  await expect(page.locator(TS_TAB).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(PY_TAB).first()).toBeFocused();
  await expect(page.locator(PY_TAB).first()).toHaveAttribute("aria-selected", "true");
});

test("selecting one tab selects the same language on every block", async ({ page }) => {
  await page.goto(CHAPTER);
  const groups = page.locator(".zi-code[data-code-group]");
  expect(await groups.count()).toBeGreaterThan(1);
  await page.locator(PY_TAB).nth(1).click();
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
  for (let i = 0; i < (await groups.count()); i++) {
    const group = groups.nth(i);
    if ((await group.locator('.zi-code-tabs [role="tab"]').count()) === 0) continue;
    await expect(group.locator(PY_TAB)).toHaveAttribute("aria-selected", "true");
    await expect(group.locator('pre[role="tabpanel"][data-lang-only="py"]')).toBeVisible();
    await expect(group.locator('pre[role="tabpanel"][data-lang-only="ts"]')).toBeHidden();
  }
});

test("a tab choice is saved in aieb:v1.lang and survives a reload", async ({ page }) => {
  await page.goto(CHAPTER);
  await page.locator(PY_TAB).first().click();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("aieb:v1") ?? "null"));
  expect(stored.lang).toBe("py");
  await page.reload();
  await expect(page.locator(PY_TAB).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('pre[role="tabpanel"][data-lang-only="ts"]').first()).toBeHidden();
});

test("?lang=py selects Python without any stored state", async ({ page }) => {
  await page.goto(CHAPTER + "?lang=py");
  await expect(page.locator("html")).toHaveAttribute("data-code-lang", "py");
  await expect(page.locator(PY_TAB).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('pre[role="tabpanel"][data-lang-only="py"]').first()).toBeVisible();
});

test("copy copies the visible panel", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    });
  });
  await page.goto(CHAPTER);
  await page.locator(PY_TAB).first().click();
  const group = page.locator(".zi-code[data-code-group]").filter({ has: page.locator(PY_TAB) }).first();
  const expected = await group.locator('pre[role="tabpanel"][data-lang-only="py"]').textContent();
  await group.locator(".zi-code-copy").click();
  expect(await page.evaluate(() => document.documentElement.dataset.copied)).toBe(expected);
  await expect(group.locator(".zi-copy-status")).toHaveText("Copied.");
});

test("tabs work with storage blocked and raise no page errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new Error("blocked");
    };
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
  });
  await page.goto(CHAPTER + "?lang=py");
  await expect(page.locator("html")).toHaveAttribute("data-storage", "off");
  await expectLanguage(page, "py");
  await selectTypeScriptTab(page);
  await expectLanguage(page, "ts");
  expect(errors).toEqual([]);
});

test("axe finds no serious or critical violation on a code page", async ({ page }) => {
  await page.goto(CHAPTER);
  await expect(page.locator(PY_TAB).first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => ({ rule: v.id, targets: v.nodes.map((n) => n.target) }))).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("both panels and their language labels remain visible, and the tablist stays hidden", async ({ page }) => {
    await page.goto(CHAPTER);
    const groups = page.locator(".zi-code[data-code-group]");
    expect(await groups.count()).toBeGreaterThan(1);
    await expect(page.locator(".zi-code-tabs").first()).toBeHidden();
    await expect(page.locator('pre[role="tabpanel"][data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre[role="tabpanel"][data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator('.nojs-label[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('.nojs-label[data-lang-only="py"]').first()).toBeVisible();
  });
});
