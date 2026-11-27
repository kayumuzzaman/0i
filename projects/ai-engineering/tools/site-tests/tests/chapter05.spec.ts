import { expect, test } from "./fixtures";

const CHAPTER = "chapters/05-sampling-and-the-context-window.html";

test("sampling filters, greedy selection and reset", async ({ page }) => {
  await page.goto(CHAPTER);
  const rows = page.locator("#sampling-explorer tbody tr");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0).locator("td").nth(1)).toHaveText("66.52%");
  await expect(rows.nth(3).locator("td").nth(1)).toHaveText("0.00%");
  await page.locator("#sampling-k").fill("1");
  await expect(rows.nth(0).locator("td").nth(1)).toHaveText("100.00%");
  await page.locator("#sampling-temperature").fill("0");
  await page.getByRole("button", { name: "Draw a token", exact: true }).click();
  await expect(page.locator("[data-sampling-draw]")).toContainText("selected “tea”");
  await page.getByRole("button", { name: "Reset sampling" }).click();
  await expect(page.locator("#sampling-k")).toHaveValue("0");
  await expect(page.locator("#sampling-temperature")).toHaveValue("1");
  await page.locator("#sampling-p").fill("1");
  await expect(rows.nth(4).locator("td").nth(1)).toHaveText("1.17%");
});

test("invalid top-k is reported without drawing stale probabilities", async ({ page }) => {
  await page.goto(CHAPTER);
  await page.getByRole("button", { name: "Draw a token", exact: true }).click();
  await expect(page.locator("[data-sampling-draw]")).toContainText("selected");
  await page.locator("#sampling-k").fill("-1");
  await expect(page.locator("[data-sampling-status]")).toContainText("integer from 0 to 5");
  await page.getByRole("button", { name: "Draw a token", exact: true }).click();
  await expect(page.locator("[data-sampling-draw]")).not.toContainText("selected");
  await page.getByRole("button", { name: "Reset sampling" }).click();
  await expect(page.locator("[data-sampling-status]")).toContainText("3 of 5");
});

test("context budget reports fit, exact capacity, overflow and invalid input", async ({ page }) => {
  await page.goto(CHAPTER);
  const status = page.locator("[data-budget-status]");
  await expect(status).toContainText("296 tokens left. Fits.");
  await page.locator("#budget-documents").fill("1696");
  await expect(status).toContainText("0 tokens left. Fits.");
  await page.locator("#budget-documents").fill("3000");
  await expect(status).toContainText("1,304 tokens over the window. Does not fit.");
  await expect(page.locator("[data-budget-scaling]")).toContainText("scales to the allocation");
  await page.locator("#budget-window").fill("0");
  await expect(status).toContainText("window must be positive");
  await expect(page.locator(".budget-track")).toBeHidden();
  await page.getByRole("button", { name: "Reset budget" }).click();
  await expect(status).toContainText("296 tokens left. Fits.");
  await expect(page.locator(".budget-track")).toBeVisible();
});

test("real snippets follow the selected code language tab", async ({ page }) => {
  // UI2: the top-bar switch is gone; each code group has a WAI-ARIA tablist.
  await page.goto(CHAPTER);
  await expect(page.locator('pre.code[data-lang-only="ts"]')).toHaveCount(4);
  await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
  await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeHidden();
  await page.getByRole("tab", { name: "Python" }).first().click();
  await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
  await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeHidden();
});

test("copy buttons send the visible snippet text to the clipboard", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } },
    });
  });
  await page.goto(CHAPTER);
  await page.locator(".zi-code-copy").first().click();
  const status = page.locator(".zi-copy-status[role='status'][aria-live='polite']").first();
  await expect(status).toHaveText("Copied.");
  const copied = await page.evaluate(() => document.documentElement.dataset.copied);
  expect(copied).toBe(await page.locator("pre.code:visible").first().textContent());
});

test("Listen can start and stop through the browser speech interface", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", { value: { speak() {}, cancel() {} } });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class { constructor(public text: string) {} },
    });
  });
  await page.goto(CHAPTER);
  const listen = page.locator("button.zi-listen");
  await expect(listen).toHaveAttribute("aria-label", "Listen to this chapter");
  await listen.click();
  await expect(listen).toHaveAttribute("aria-pressed", "true");
  await expect(listen).toHaveAttribute("aria-label", "Pause listening");
  await listen.click();
  await expect(listen).toHaveAttribute("aria-pressed", "false");
});

test.skip("exercise hints are exclusive and the page works from disk", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(new URL(`../../../${CHAPTER}`, import.meta.url).href);
  await expect(page.locator("[data-budget-status]")).toContainText("296 tokens left");
  const hints = page.locator('details[name="hints-05-2"]');
  await hints.nth(0).locator("summary").click();
  await expect(hints.nth(0)).toHaveAttribute("open", "");
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
  await expect(hints.nth(1)).toHaveAttribute("open", "");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("chapter text is readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(new URL(`../../../${CHAPTER}`, import.meta.url).href);
    await expect(page.locator("pre.code")).toHaveCount(8);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    // Both languages show, so each panel must say which it is (spec §6): every visible language panel
    // (code, output, command) is preceded by a visible label, from the markup or from CSS.
    const labels = await page.evaluate(() => {
      const bad: string[] = [];
      let count = 0;
      for (const pre of Array.from(document.querySelectorAll<HTMLElement>("main pre[data-lang-only]"))) {
        const lang = pre.getAttribute("data-lang-only") === "ts" ? "TypeScript" : "Python";
        const before = getComputedStyle(pre, "::before").content.replace(/^"|"$/g, "");
        const prev = pre.previousElementSibling as HTMLElement | null;
        const visible = (el: HTMLElement | null) => !!el && getComputedStyle(el).display !== "none";
        const text = before.includes(lang) ? before : visible(prev) ? (prev?.textContent ?? "") : "";
        count++;
        if (!text.includes(lang)) bad.push(pre.outerHTML.slice(0, 80));
      }
      return { bad, count };
    });
    expect(labels.count).toBeGreaterThan(8);
    expect(labels.bad).toEqual([]);
    await expect(page.locator("noscript p")).toBeVisible();
    await expect(page.locator("noscript p")).toContainText("JavaScript is disabled");
  } finally {
    await context.close();
  }
});

test("with JavaScript the no-script language labels are hidden (the switch is the label)", async ({ page }) => {
  await page.goto(CHAPTER);
  expect(await page.locator(".lang-label").count()).toBeGreaterThanOrEqual(8);
  await expect(page.locator(".lang-label").first()).toBeHidden();
  await expect(page.locator(".lang-label:visible")).toHaveCount(0);
});

const probabilities = async (page: import("@playwright/test").Page, column: number) =>
  page.locator("#sampling-explorer tbody tr").evaluateAll(
    (rows, c) => rows.map((r) => r.querySelectorAll("td")[c].textContent),
    column,
  );

test("temperature rescales the distribution, in both columns", async ({ page }) => {
  await page.goto(CHAPTER);
  await page.locator("#sampling-p").fill("1");
  await page.locator("#sampling-temperature").fill("0.5");
  await expect.poll(() => probabilities(page, 1)).toEqual(["86.47%", "11.70%", "1.58%", "0.21%", "0.03%"]);
  expect(await probabilities(page, 0)).toEqual(["86.47%", "11.70%", "1.58%", "0.21%", "0.03%"]);
  await page.locator("#sampling-temperature").fill("2");
  await expect.poll(() => probabilities(page, 1)).toEqual(["42.87%", "26.00%", "15.77%", "9.56%", "5.80%"]);
  expect(await probabilities(page, 0)).toEqual(["42.87%", "26.00%", "15.77%", "9.56%", "5.80%"]);
});

test("temperature 0 is greedy for every k, with no NaN anywhere", async ({ page }) => {
  await page.goto(CHAPTER);
  await page.locator("#sampling-temperature").fill("0");
  for (const k of ["0", "1", "3"]) {
    await page.locator("#sampling-k").fill(k);
    await expect.poll(() => probabilities(page, 1)).toEqual(["100.00%", "0.00%", "0.00%", "0.00%", "0.00%"]);
    expect(await probabilities(page, 0)).toEqual(["100.00%", "0.00%", "0.00%", "0.00%", "0.00%"]);
    expect(await page.locator("#sampling-explorer").innerText()).not.toMatch(/NaN/);
  }
  await page.getByRole("button", { name: "Draw a token", exact: true }).click();
  await expect(page.locator("[data-sampling-draw]")).toContainText("selected “tea”");
});

const stored = (page: import("@playwright/test").Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("aieb:v1") ?? "{}"));

test("chapter page has no mark-done controls and records its last position", async ({ page }) => {
  await page.goto(CHAPTER);
  // UI2: no injected chapter/section/lab/exercise checkboxes, and no menu done state.
  await expect(page.getByRole("checkbox", { name: /Mark done/ })).toHaveCount(0);
  await expect(page.locator('input[data-done], .done-toggle, #chapter-progress')).toHaveCount(0);
  await expect(page.locator('#zi-drawer .zi-side-toc a[href*="05-sampling"]')).not.toHaveClass(/is-done/);
  const data = await stored(page);
  expect(data.done).toEqual({}); // legacy field stays readable, never written
  expect(data.last.u).toBe(CHAPTER);
  expect(data.last.t).toContain("Sampling and the context window");
  expect(data.last.ts).toBeGreaterThan(0);
});

test("a chapter page is readable on a phone with no mark-done toggles", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(CHAPTER);
  await expect(page.getByRole("checkbox", { name: /Mark done/ })).toHaveCount(0);
  await expect(page.locator("main h1")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("chapter page with storage blocked works and injects nothing", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  });
  await page.goto(CHAPTER);
  await expect(page.locator("input[data-done]")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-storage", "off");
  await expect(page.locator("#chapter-progress")).toHaveCount(0);
});

test("a future-version store is not touched by a chapter page view", async ({ page }) => {
  const future = JSON.stringify({ v: 2, done: { c1: true } });
  await page.addInitScript((raw) => {
    if (!localStorage.getItem("aieb:v1")) localStorage.setItem("aieb:v1", raw);
  }, future);
  await page.goto(CHAPTER);
  // Reading is in memory only ("nothing you do here is saved"), including the last position.
  expect(await page.evaluate(() => localStorage.getItem("aieb:v1"))).toBe(future);
  await expect(page.locator("main h1")).toBeVisible();
});
