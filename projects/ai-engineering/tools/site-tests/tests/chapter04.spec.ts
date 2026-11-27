import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/04-inside-an-llm.html";
const fromDisk = () => new URL(`../../../${CHAPTER}`, import.meta.url).href;

// Sets the textarea in one step (as a paste would) and reports how long the page took to respond.
const paste = (page: Page, text: string) =>
  page.evaluate((value) => {
    const input = document.querySelector<HTMLTextAreaElement>("#tokenizer-input");
    if (!input) throw new Error("no tokenizer input");
    const start = performance.now();
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return performance.now() - start;
  }, text);

const tokenCount = async (page: Page) => {
  const text = (await page.locator("[data-token-count]").textContent()) ?? "";
  const match = /^([\d,]+) tokens?/.exec(text);
  if (!match?.[1]) throw new Error(`unexpected status: ${text}`);
  return Number(match[1].replaceAll(",", ""));
};

for (const [name, url] of [
  ["over http", CHAPTER],
  ["from file://", ""],
] as const) {
  test(`tokenizer handles empty, emoji, CJK and long input (${name}, 375 px)`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(url || fromDisk());
    const status = page.locator("[data-token-count]");
    await expect(status).toContainText("tokens");

    await paste(page, "");
    await expect(status).toHaveText(/^0 tokens · 0 characters · 0 UTF-8 bytes/);
    await expect(page.locator("[data-token-pieces] [data-token]")).toHaveCount(0);

    await paste(page, " the");
    expect(await tokenCount(page)).toBe(1);
    await paste(page, " the the the");
    expect(await tokenCount(page)).toBe(3);

    for (const text of ["🦊", "👩🏽‍💻", "日本語のテキスト"]) {
      await paste(page, text);
      const count = await tokenCount(page);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(new TextEncoder().encode(text).length);
      await expect(page.locator("[data-token-pieces] [data-token]")).toHaveCount(count);
    }

    const long = "Tokens are pieces of text. 日本語 🎉 ".repeat(3000).slice(0, 100_000);
    const elapsed = await paste(page, long);
    expect(elapsed).toBeLessThan(1000);
    expect(await tokenCount(page)).toBeGreaterThan(0);
    // Characters are code points (as in Python), so the emoji count once each.
    await expect(status).toContainText(`${[...long].length.toLocaleString("en-US")} characters`);
    await expect(status).toContainText("UTF-8 bytes");
    // Only a prefix of the pieces is drawn, so the page stays responsive.
    expect(await page.locator("[data-token-pieces] [data-token]").count()).toBeLessThanOrEqual(500);
    await expect(page.locator("[data-token-pieces-note]")).toContainText("first");

    // The prose mentions NaN in the failure-modes table, so check the live playgrounds.
    expect(await page.locator("#playgrounds").innerText()).not.toMatch(/NaN|undefined|Infinity/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("tokenizer samples and cost estimate use dated prices", async ({ page }) => {
  await page.goto(CHAPTER);
  await page.getByRole("button", { name: "Japanese sample", exact: true }).click();
  const japanese = await tokenCount(page);
  await page.getByRole("button", { name: "English sample", exact: true }).click();
  const english = await tokenCount(page);
  expect(japanese).toBeGreaterThan(0);
  expect(english).toBeGreaterThan(0);
  // The teaching vocabulary never saw Japanese, so it falls back to bytes.
  expect(japanese).toBeGreaterThan(english);
  await expect(page.locator("[data-token-cost]")).toContainText("EXAMPLE");
  await expect(page.locator("[data-token-cost]")).toContainText("checked 18 Nov 2026");
  await page.locator("#tokenizer-output-tokens").fill("-5");
  await expect(page.locator("[data-token-cost]")).toContainText("whole number");
  expect(await page.locator("#tokenizer-playground").innerText()).not.toMatch(/NaN/);
});

test("attention viewer masks the future and rows sum to 100%", async ({ page }) => {
  await page.goto(CHAPTER);
  const rows = page.locator("#attention-viewer tbody tr");
  const count = await rows.count();
  expect(count).toBeGreaterThanOrEqual(4);
  const cells = async () =>
    rows.evaluateAll((trs) =>
      trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent ?? "")),
    );
  const masked = await cells();
  masked.forEach((row, i) => {
    row.forEach((cell, j) => {
      if (j > i) expect(cell).toBe("—");
    });
    const total = row.filter((c) => c !== "—").reduce((sum, c) => sum + Number.parseFloat(c), 0);
    expect(Math.abs(total - 100)).toBeLessThan(0.6);
  });
  expect(masked[0]?.[0]).toBe("100.0%");
  await page.getByLabel("Causal mask").uncheck();
  const open = await cells();
  expect(open[0]?.[0]).not.toBe("100.0%");
  expect(open.flat()).not.toContain("—");
  await page.getByLabel("Causal mask").check();
  await page.locator("#attention-query").selectOption({ index: count - 1 });
  await expect(page.locator("[data-attention-status]")).toContainText("attends most to");
  expect(await page.locator("#attention-viewer").innerText()).not.toMatch(/NaN/);
});

test("next-token loop steps, stops at the end token and resets", async ({ page }) => {
  await page.goto(CHAPTER);
  const step = page.getByRole("button", { name: "Next step", exact: true });
  const text = page.locator("[data-loop-text]");
  const start = (await text.textContent()) ?? "";
  await step.click();
  await expect(text).not.toHaveText(start);
  await expect(page.locator("[data-loop-status]")).toContainText("Step 1");
  for (let i = 0; i < 20 && (await step.isEnabled()); i++) await step.click();
  await expect(step).toBeDisabled();
  await expect(page.locator("[data-loop-status]")).toContainText("end");
  await page.getByRole("button", { name: "Reset loop", exact: true }).click();
  await expect(text).toHaveText(start);
  await expect(step).toBeEnabled();
  expect(await page.locator("#next-token-loop").innerText()).not.toMatch(/NaN/);
});

test("exercise hints open one at a time", async ({ page }) => {
  await page.goto(CHAPTER);
  const hints = page.locator('details[name="hints-04-3"]');
  await hints.nth(0).locator("summary").click();
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
  await expect(hints.nth(1)).toHaveAttribute("open", "");
});

// The playgrounds mirror the TS/Python reference. chapter04-reference.json was generated from
// code/ts/examples/04 and the exercise 04.1 solution (see fixtures/generate-chapter04-reference.ts);
// these tests fail if the browser maths drifts from it (BPE rank order, the sqrt(d) scale, the cost formula).
type Reference = {
  tokens: { text: string; ids: number[]; count: number; pieces: string[] }[];
  attention: { tokens: string[]; masked: (number | null)[][]; unmasked: number[][] };
  cost: { text: string; inputTokens: number; outputTokens: number; lines: { label: string; usd: string }[] }[];
};
const reference = JSON.parse(
  readFileSync(new URL("../fixtures/chapter04-reference.json", import.meta.url), "utf8"),
) as Reference;

test("tokenizer ids, pieces and counts match the reference implementation", async ({ page }) => {
  await page.goto(CHAPTER);
  for (const expected of reference.tokens) {
    await paste(page, expected.text);
    const shown = await page.locator("[data-token-pieces] [data-token]").evaluateAll((spans) =>
      spans.map((s) => ({ id: Number(s.getAttribute("data-token")), label: s.textContent ?? "" })),
    );
    expect(shown.map((s) => s.id), expected.text).toEqual(expected.ids);
    // The page draws a space as "·"; the reference prints JSON strings, or <hex> for part of a character.
    const labels = expected.pieces.map((p) => (p.startsWith("<") ? p : (JSON.parse(p) as string).replace(/ /g, "·")));
    expect(shown.map((s) => s.label), expected.text).toEqual(labels);
    expect(await tokenCount(page)).toBe(expected.count);
  }
});

test("attention weights match the reference, with and without the mask", async ({ page }) => {
  await page.goto(CHAPTER);
  const cells = () =>
    page.locator("#attention-viewer tbody tr").evaluateAll((trs) =>
      trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.firstElementChild?.textContent ?? "")),
    );
  const show = (rows: (number | null)[][]) =>
    rows.map((row) => row.map((w) => (w === null ? "—" : `${(w * 100).toFixed(1)}%`)));
  expect(await cells()).toEqual(show(reference.attention.masked));
  await page.getByLabel("Causal mask").uncheck();
  expect(await cells()).toEqual(show(reference.attention.unmasked));
});

test("cost estimate matches the reference formula", async ({ page }) => {
  await page.goto(CHAPTER);
  for (const expected of reference.cost) {
    await paste(page, expected.text);
    await page.locator("#tokenizer-output-tokens").fill(String(expected.outputTokens));
    const line = (await page.locator("[data-token-cost]").textContent()) ?? "";
    expect(line).toContain(`with ${expected.inputTokens.toLocaleString("en-US")} input and ${expected.outputTokens} output tokens`);
    for (const price of expected.lines) expect(line).toContain(`${price.label} $${price.usd}`);
  }
});

test("without JavaScript the playgrounds explain themselves", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(fromDisk());
    await expect(page.locator("noscript p").first()).toContainText("JavaScript is disabled");
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
  } finally {
    await context.close();
  }
});
