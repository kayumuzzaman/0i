import { expect, test } from "./fixtures";
import { expectLanguage, selectPythonTab } from "./code-tabs-helpers";

const CHAPTER = "chapters/06-the-model-landscape.html";

type Model = {
  id: string;
  priceOut: number | null;
  contextWindow: number | null;
  licence: string;
  roles: string[];
};

async function models(page: import("@playwright/test").Page): Promise<Model[]> {
  return page.evaluate(() => (window as unknown as { CHAPTER_06_MODELS: Model[] }).CHAPTER_06_MODELS);
}
const shown = async (page: import("@playwright/test").Page) =>
  page.locator("#mc-results tr").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-model-id")));

test.describe("model chooser", () => {
  for (const width of [375, 1280]) {
    test(`lists every model and fits the page at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(CHAPTER);
      const all = await models(page);
      await expect(page.locator("#mc-results tr")).toHaveCount(all.length);
      await expect(page.locator("#mc-count")).toContainText(
        `${all.length} of the ${all.length} models in the catalogue match your filters.`,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }

  test("the role filter keeps only models whose provider states that role", async ({ page }) => {
    await page.goto(CHAPTER);
    await page.locator("#mc-task").selectOption("high-volume");
    expect((await shown(page)).sort()).toEqual(["claude-haiku-5-5", "gpt-6-luna"]);
    await page.locator("#mc-task").selectOption("hardest");
    expect((await shown(page)).sort()).toEqual(["claude-fable-5-2", "claude-opus-5-5", "gpt-6.2-astra"]);
  });

  test("a price limit hides over-limit models and, separately, models with no confirmed price", async ({ page }) => {
    await page.goto(CHAPTER);
    const all = await models(page);
    await page.locator("#mc-max-price-out").fill("1");
    const ids = await shown(page);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const m = all.find((x) => x.id === id);
      expect(m?.priceOut).not.toBeNull();
      expect(m?.priceOut as number).toBeLessThanOrEqual(1);
    }
    const unknown = all.filter((m) => m.priceOut === null).length;
    await expect(page.locator("#mc-count")).toContainText(
      `${unknown} of the ${all.length} models in the catalogue have no confirmed output price`,
    );
  });

  test("the unconfirmed count is about the catalogue, so other filters do not change it", async ({ page }) => {
    await page.goto(CHAPTER);
    const all = await models(page);
    const unknownPrice = all.filter((m) => m.priceOut === null).length;
    const unknownContext = all.filter((m) => m.contextWindow === null).length;
    const unknownBoth = all.filter((m) => m.priceOut === null || m.contextWindow === null).length;
    expect(unknownPrice).toBeGreaterThan(0);
    expect(unknownContext).toBeGreaterThan(0);

    // A price limit alone.
    await page.locator("#mc-max-price-out").fill("1");
    await expect(page.locator("#mc-count")).toContainText(
      `${unknownPrice} of the ${all.length} models in the catalogue have no confirmed output price`,
    );

    // The role filter used to remove every unpriced model before the count could
    // see it, so the sentence disappeared. It must survive the role filter.
    await page.locator("#mc-task").selectOption("hardest");
    await expect(page.locator("#mc-count")).toContainText(
      `${unknownPrice} of the ${all.length} models in the catalogue have no confirmed output price`,
    );

    // The provider filter must not change it either.
    await page.locator("#mc-provider").selectOption("google");
    await expect(page.locator("#mc-count")).toContainText(
      `${unknownPrice} of the ${all.length} models in the catalogue have no confirmed output price`,
    );

    // Both limits together count the union over the whole catalogue.
    await page.locator("#mc-task").selectOption("any");
    await page.locator("#mc-provider").selectOption("any");
    await page.locator("#mc-min-context").fill("1000000");
    await expect(page.locator("#mc-count")).toContainText(
      `${unknownBoth} of the ${all.length} models in the catalogue have no confirmed output price or context window`,
    );
  });

  test("a context limit keeps only models at or above it, and not unknown ones", async ({ page }) => {
    await page.goto(CHAPTER);
    const all = await models(page);
    await page.locator("#mc-min-context").fill("1000000");
    const ids = await shown(page);
    expect(ids).toContain("claude-haiku-5-5");
    expect(ids).not.toContain("gemma-4-31b");
    expect(ids).not.toContain("mistral-large-4"); // context not confirmed
    for (const id of ids) expect(all.find((m) => m.id === id)?.contextWindow as number).toBeGreaterThanOrEqual(1_000_000);
  });

  test("the permissive-licence filter keeps Apache 2.0 and MIT only", async ({ page }) => {
    await page.goto(CHAPTER);
    await page.locator("#mc-licence").selectOption("permissive");
    expect((await shown(page)).sort()).toEqual(["deepseek-flash", "gemma-4-31b", "mistral-small-4", "qwen3.8-27b"]);
    await page.locator("#mc-licence").selectOption("weights");
    const ids = await shown(page);
    expect(ids).toContain("mistral-large-4");
    expect(ids).not.toContain("claude-opus-5-5");
  });

  test("sorting by price puts unpriced models last", async ({ page }) => {
    await page.goto(CHAPTER);
    const all = await models(page);
    await page.locator("#mc-sort").selectOption("price");
    const prices = (await shown(page)).map((id) => all.find((m) => m.id === id)?.priceOut ?? null);
    const firstNull = prices.indexOf(null);
    expect(firstNull).toBeGreaterThan(0);
    expect(prices.slice(firstNull).every((p) => p === null)).toBe(true);
    const priced = prices.slice(0, firstNull) as number[];
    expect([...priced].sort((a, b) => a - b)).toEqual(priced);
  });

  test("reset restores the full list; an invalid limit is reported", async ({ page }) => {
    await page.goto(CHAPTER);
    const all = await models(page);
    await page.locator("#mc-licence").selectOption("permissive");
    await page.locator("#mc-max-price-out").fill("-3");
    await expect(page.locator("#mc-count")).toContainText("Enter a number of zero or more");
    await expect(page.locator("#mc-results tr")).toHaveCount(0);
    await page.getByRole("button", { name: "Reset filters" }).click();
    await expect(page.locator("#mc-results tr")).toHaveCount(all.length);
    await expect(page.locator("#mc-max-price-out")).toHaveValue("");
  });
});

test.describe("cost calculator", () => {
  test("prices the default request and a month of requests", async ({ page }) => {
    await page.goto(CHAPTER);
    await expect(page.locator("#cc-model")).toHaveValue("claude-fable-5-2");
    // 5,000 uncached x $8 + 15,000 cached x $0.20 + 600 output x $40, per million tokens
    await expect(page.locator("#cc-total")).toHaveText("$0.067");
    await expect(page.locator("#cc-monthly")).toHaveText("$2,010.00");
    await expect(page.locator("#cc-breakdown tr")).toHaveCount(3);
    await expect(page.locator(".cc-cached")).toHaveCount(1);
  });

  test("a prompt over the long-context threshold reprices the whole request", async ({ page }) => {
    await page.goto(CHAPTER);
    await page.locator("#cc-model").selectOption("claude-haiku-5-5");
    await page.locator("#cc-input-tokens").fill("150000");
    await page.locator("#cc-cached-input").fill("120000");
    await page.locator("#cc-output-tokens").fill("800");
    await expect(page.locator("#cc-total")).toHaveText("$0.023");
    await expect(page.locator("#cc-monthly")).toHaveText("$690.00");
    await expect(page.locator("#cc-status")).toContainText("long-context rates apply");
    await page.locator("#cc-input-tokens").fill("90000");
    await page.locator("#cc-cached-input").fill("0");
    await expect(page.locator("#cc-status")).toContainText("Standard rates apply");
  });

  test("OpenAI reprices the full request above its threshold, as its pricing page now says", async ({ page }) => {
    await page.goto(CHAPTER);
    await page.locator("#cc-model").selectOption("gpt-6.2-sol");
    await page.locator("#cc-input-tokens").fill("300000");
    await page.locator("#cc-cached-input").fill("0");
    await page.locator("#cc-output-tokens").fill("0");
    await expect(page.locator("#cc-total")).toHaveText("$1.20"); // all 300,000 x $4 per million, not only the last 28,000
    await expect(page.locator("#cc-status")).toContainText("long-context rates apply");
    await expect(page.locator("#cc-status")).not.toContainText("Assumption");
  });

  test("thinking tokens are billed as output", async ({ page }) => {
    await page.goto(CHAPTER);
    await page.locator("#cc-model").selectOption("claude-sonnet-5-5");
    await page.locator("#cc-input-tokens").fill("1000000");
    await page.locator("#cc-cached-input").fill("0");
    await page.locator("#cc-output-tokens").fill("0");
    await page.locator("#cc-thinking-tokens").fill("100000");
    await expect(page.locator("#cc-total")).toHaveText("$3.00"); // $2 input + 100,000 x $10 per million
  });

  test("impossible inputs are explained instead of calculated", async ({ page }) => {
    await page.goto(CHAPTER);
    await page.locator("#cc-cached-input").fill("999999");
    await expect(page.locator("#cc-status")).toContainText("cannot exceed");
    await expect(page.locator("#cc-total")).toHaveText("n/a");
    await page.locator("#cc-cached-input").fill("1.5");
    await expect(page.locator("#cc-status")).toContainText("whole numbers");
    await page.getByRole("button", { name: "Reset calculator" }).click();
    await expect(page.locator("#cc-total")).toHaveText("$0.067");
  });

  test("lists only models with a first-party price", async ({ page }) => {
    await page.goto(CHAPTER);
    const all = await models(page);
    const priced = all.filter((m) => (m as unknown as { priceIn: number | null }).priceIn !== null).length;
    await expect(page.locator("#cc-model option")).toHaveCount(priced);
  });
});

test("the price table in the text matches the catalogue the playgrounds use", async ({ page }) => {
  await page.goto(CHAPTER);
  const rows = await page.locator("#price-table tbody tr").evaluateAll((trs) =>
    trs.map((tr) => ({
      id: tr.getAttribute("data-model-id") as string,
      cells: Array.from(tr.querySelectorAll("td")).map((td) => td.textContent as string),
    })),
  );
  const data = await page.evaluate(() =>
    (window as unknown as { CHAPTER_06_MODELS: Record<string, unknown>[] }).CHAPTER_06_MODELS,
  );
  expect(rows.length).toBeGreaterThanOrEqual(10);
  const usd = (n: number) => `$${n.toFixed(3).replace(/0$/, "")}`;
  for (const row of rows) {
    const m = data.find((x) => x.id === row.id) as Record<string, number>;
    expect(m, row.id).toBeTruthy();
    expect(row.cells[0], row.id).toBe(usd(m.priceIn));
    expect(row.cells[1], row.id).toBe(usd(m.priceCachedIn));
    expect(row.cells[2], row.id).toBe(usd(m.priceOut));
    expect(row.cells[3], row.id).toBe(m.contextWindow === null ? "not confirmed" : m.contextWindow.toLocaleString("en-US"));
  }
});

test.describe("page", () => {
  test("has its structure, figures, sources and a Listen control", async ({ page }) => {
    await page.goto(CHAPTER);
    for (const id of ["why", "mental-model", "lab", "exercises", "failure-modes", "check-yourself", "sources", "playgrounds"]) {
      await expect(page.locator(`#${id}`)).toBeAttached();
    }
    expect(await page.locator("figure.chapter-figure").count()).toBeGreaterThanOrEqual(3);
    await expect(page.locator("button.zi-listen")).toBeVisible();
    expect(await page.locator('#sources a[href^="https://"]').count()).toBeGreaterThan(5);
    expect(await page.locator("[data-topic]").count()).toBeGreaterThanOrEqual(34);
  });

  test("every scrollable table region can be focused by keyboard and is named", async ({ page }) => {
    await page.goto(CHAPTER);
    const bad = await page.locator("main .table-scroll").evaluateAll((els) =>
      els.filter((e) => e.getAttribute("tabindex") !== "0" || e.getAttribute("role") !== "region" || !e.getAttribute("aria-label")).length,
    );
    expect(bad).toBe(0);
  });

  test("snippets follow the language tabs", async ({ page }) => {
    await page.goto(CHAPTER);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeHidden();
    await selectPythonTab(page);
    await expectLanguage(page, "py");
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeHidden();
  });

  test.skip("loads with no console errors, from disk too, and the tools work from file://", async ({ page, browserName }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(new URL(`../../../${CHAPTER}`, import.meta.url).href);
    await expect(page.locator("#mc-results tr").first()).toBeVisible();
    await expect(page.locator("#cc-total")).toHaveText("$0.067");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors, browserName).toEqual([]);
  });
});
