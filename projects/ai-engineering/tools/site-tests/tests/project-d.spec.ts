import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const PAGE = "projects/d-research-agent.html";
const OVER_HTTP = PAGE;
const FROM_DISK = new URL("../../../projects/d-research-agent.html", import.meta.url).href;

const SECTION_IDS = [
  "brief",
  "requirements",
  "architecture",
  "run",
  "build",
  "extend",
  "acceptance",
  "failure-modes",
  "sources",
];

function watch(page: Page) {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      const text = message.text();
      // file:// pages cannot load the stylesheet via CORS; this is a browser
      // restriction, not a page defect. Any other console error still fails.
      if (
        text.includes("Cross origin requests are only supported for") ||
        text.includes("due to access control checks") ||
        text.includes("net::ERR_FAILED")
      ) {
        return;
      }
      errors.push(text);
    }
  });
  page.on("pageerror", (error) => {
    if (
      error.message.includes("due to access control checks") ||
      error.message.includes("Cross origin requests")
    ) {
      return;
    }
    errors.push(error.message);
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      !["file:", "data:", "blob:"].includes(url.protocol) &&
      url.hostname !== "127.0.0.1" &&
      !/fonts\.(googleapis|gstatic)\.com/.test(url.hostname)
    ) {
      requests.push(request.url());
    }
  });
  return { errors, requests };
}

async function noSideScroll(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
}

for (const [where, url] of [
  ["over http", OVER_HTTP],
  ["from disk", FROM_DISK],
] as const) {
  for (const width of [375, 1280]) {
    test(`${where} at ${width} px: loads with 9 sections, figures, listen button, and playground`, async ({
      page,
    }) => {
      const seen = watch(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url);

      // Verify all 9 project section IDs are present
      for (const id of SECTION_IDS) {
        await expect(page.locator(`#${id}`)).toHaveCount(1);
      }

      // Verify Listen button
      const listenBtn = page.locator("button.zi-listen");
      await expect(listenBtn).toHaveCount(1);
      await expect(listenBtn).toHaveText("Listen");

      // Verify at least 3 figures
      const figures = page.locator("figure");
      await expect(figures).toHaveCount(3);

      // Verify sync code regions exist for both languages
      await expect(page.locator('pre[data-lang-only="ts"]')).not.toHaveCount(0);
      await expect(page.locator('pre[data-lang-only="py"]')).not.toHaveCount(0);

      // Verify interactive research agent playground
      const playground = page.locator("#project-d-playground");
      await expect(playground).toBeVisible();

      // Check plan viewer has steps
      const planSteps = playground.locator("#plan-list li");
      await expect(planSteps).toHaveCount(3);

      // Check source inspector has evidence cards
      const sourceCards = playground.locator("#source-list .source-card");
      await expect(sourceCards).toHaveCount(4);
      await expect(playground.locator("#source-list")).toContainText("KES-DOC-001");
      await expect(playground.locator("#source-list")).toContainText("KES-DOC-002");
      await expect(playground.locator("#source-list")).toContainText("KES-DOC-005");

      // Check synthesized report with inline citation buttons
      const report = playground.locator("#report-output");
      await expect(report).toBeVisible();
      await expect(report).toContainText("Kestrel Platform Architecture");
      const citationBtns = report.locator(".citation-btn");
      await expect(citationBtns).not.toHaveCount(0);

      // Test citation click highlights source card
      await citationBtns.first().click();
      const firstCard = playground.locator("#card-KES-DOC-001");
      await expect(firstCard).toHaveClass(/highlighted/);

      // Test search comparison toggle
      const compareBtn = playground.locator("#btn-compare-search");
      await compareBtn.click();
      const comparisonSection = playground.locator("#comparison-section");
      await expect(comparisonSection).toBeVisible();
      await expect(playground.locator("#corpus-comparison-list")).toContainText("KES-DOC-001");
      await expect(playground.locator("#hosted-comparison-list")).toContainText("WEB-");

      // Verify responsive layout
      await noSideScroll(page);

      // Touch target sizing check on phone viewport
      if (width === 375) {
        const undersized = await page.evaluate(() =>
          [...document.querySelectorAll("#project-d-playground button, #project-d-playground select")]
            .filter((el) => (el as HTMLElement).offsetParent !== null)
            .map((el) => {
              const box = el.getBoundingClientRect();
              return { tag: el.tagName, text: el.textContent?.slice(0, 20), w: box.width, h: box.height };
            })
            .filter((b) => b.h < 43.5 && !b.text?.includes("[KES-DOC")),
        );
        expect(undersized).toEqual([]);
      }

      // Accessibility scan
      const { violations } = await new AxeBuilder({ page })
        .disableRules(["color-contrast"])
        .analyze();
      const blocking = violations.filter((v) =>
        ["serious", "critical"].includes(v.impact ?? ""),
      );
      expect(blocking).toEqual([]);

      // Verify no runtime console errors or rogue network requests. Browsers block
      // web fonts for pages opened from disk (origin "null"); that is a file://
      // policy, not a page error, so only those font messages are ignored.
      expect(seen.errors.filter((e) => !/Origin null is not allowed by Access-Control-Allow-Origin/.test(e))).toEqual([]);
      expect(seen.requests).toEqual([]);
    });
  }
}
