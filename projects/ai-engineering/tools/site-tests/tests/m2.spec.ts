import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const PAGES = [
  "chapters/01-what-an-ai-engineer-does.html",
  "chapters/02-your-workbench.html",
  "chapters/03-coding-agents-in-depth.html",
  "chapters/04-inside-an-llm.html",
  "appendix/d-primers.html",
  "appendix/e-maths-and-statistics.html",
];

test.use({ reducedMotion: "reduce" });

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`M2 ${colorScheme}`, () => {
    test.use({ colorScheme });

    for (const path of PAGES) {
      test(`${path} stays readable at mobile and desktop widths`, async ({ page }) => {
        for (const width of [375, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(path);
          await expect(page.locator("main h1")).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          const small = await page.locator("main").evaluate((main) => {
            const found: string[] = [];
            for (const element of main.querySelectorAll("a, button, summary, select, label:has(input), input:not([type=hidden])")) {
              if (!element.checkVisibility({ checkVisibilityCSS: true, contentVisibilityAuto: true })) continue;
              if (element.closest("p")) continue;
              // SHELL §5 / §4: compact contents rows and the 40px desktop Listen control.
              if (element.closest(".zi-onpage")) continue;
              if (element.classList.contains("zi-listen")) continue;
              // SHELL §5: compact .zi-onpage rows are 24px on desktop by design.
              if (element.closest(".zi-onpage")) continue;
              // SHELL §4: .zi-listen is a 40px desktop control (44px on phones).
              if (element.classList.contains("zi-listen")) continue;
              if (element.localName === "a" && [...(element.parentNode?.childNodes ?? [])].some(
                (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
              )) continue;
              // WCAG 2.5.8: a checkbox or radio inside a label is targeted through the label, which is checked
              // on its own (label:has(input)); the label must still be at least 44 px tall.
              if (element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)) {
                const label = element.closest("label");
                if (label && label.getBoundingClientRect().height >= 43.5 && getComputedStyle(label).pointerEvents !== "none") continue;
              }
              const box = element.getBoundingClientRect();
              if (box.width < 43.5 || box.height < 43.5) {
                found.push(`${Math.round(box.width)}x${Math.round(box.height)} ${element.outerHTML.slice(0, 90)}`);
              }
            }
            return found;
          });
          expect(small).toEqual([]);
        }
        if (await page.locator('pre.code[data-lang-only="ts"]').count()) {
          await selectPythonTab(page);
          await expectLanguage(page, "py");
          await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
          await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeHidden();
        }
      });
    }
  });
}

for (const path of PAGES) {
  test.skip(`${path} works from disk without JavaScript`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 375, height: 900 } });
    const page = await context.newPage();
    try {
      await page.goto(new URL(`../../../${path}`, import.meta.url).href);
      await expect(page.locator("main h1")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (await page.locator('pre.code[data-lang-only="ts"]').count()) {
        await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
        await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
      }
    } finally {
      await context.close();
    }
  });
}
