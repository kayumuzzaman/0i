import type { ConsoleMessage, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/01-what-an-ai-engineer-does.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

async function selectRagByKeyboard(page: Page) {
  const rag = page.locator("#terminology-map").getByRole("button", { name: "RAG", exact: true });
  await rag.focus();
  await page.keyboard.press("Enter");
  const detail = page.locator("[data-term-detail]");
  await expect(detail).toContainText("Retrieval-augmented generation");
  await expect(rag).toHaveAttribute("aria-pressed", "true");
  const link = detail.getByRole("link", { name: /Chapter 14/ });
  await expect(link).toHaveAttribute("href", "14-rag-end-to-end.html");
}

for (const [label, width] of [["375 px", 375], ["1280 px", 1280]] as const) {
  test(`terminology map: selecting RAG by keyboard at ${label}`, async ({ page }) => {
    const problems = watchConsole(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(CHAPTER);
    await selectRagByKeyboard(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(problems).toEqual([]);
  });
}

test.skip("terminology map works from disk (file://)", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto(FROM_DISK);
  await selectRagByKeyboard(page);
  expect(problems).toEqual([]);
});

test("selecting another term replaces the detail and Space also selects", async ({ page }) => {
  await page.goto(CHAPTER);
  const map = page.locator("#terminology-map");
  await expect(page.locator("[data-term-detail]")).toContainText("Select a term");
  const agents = map.getByRole("button", { name: "AI agent", exact: true });
  await agents.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("[data-term-detail]")).toContainText("loop");
  await expect(page.locator("[data-term-detail]").getByRole("link", { name: /Chapter 18/ })).toHaveAttribute(
    "href",
    "18-agents-from-scratch.html",
  );
  await map.getByRole("button", { name: "Inference", exact: true }).click();
  await expect(agents).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("[data-term-detail]")).toContainText("Chapter 4");
});

test("every playground term is defined in the page's own glossary and links to a real page", async ({ page }) => {
  await page.goto(CHAPTER);
  const terms = await page.evaluate(() => (window as unknown as { CHAPTER01_TERMS: { terms: { label: string; href: string }[] } }).CHAPTER01_TERMS.terms);
  expect(terms.length).toBeGreaterThanOrEqual(12);
  const written = await page.locator("#common-terms dt").allTextContents();
  const common = ["LLM", "Inference", "Training", "Vector DB", "RAG", "Prompt engineering", "AI agent", "AGI"];
  for (const term of terms.filter((t) => common.includes(t.label))) {
    expect(written.join("|").toLowerCase(), term.label).toContain(term.label.toLowerCase());
  }
  for (const term of terms) {
    const response = await page.request.get(new URL(term.href, page.url()).href);
    expect(response.ok(), term.href).toBe(true);
  }
});

test("written exercises and answers open on request, one hint at a time", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const answers = page.locator("#exercises details");
  expect(await answers.count()).toBeGreaterThanOrEqual(3);
  for (const open of await answers.evaluateAll((nodes) => nodes.map((n) => n.hasAttribute("open")))) expect(open).toBe(false);
  const hints = page.locator('details[name="hints-01-2"]');
  await hints.nth(0).locator("summary").click();
  await expect(hints.nth(0)).toHaveAttribute("open", "");
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the chapter links to the prerequisite map and has no code to run", async ({ page }) => {
  await page.goto(CHAPTER);
  await expect(page.locator('main a[href="../map.html"]').first()).toContainText(/prerequisite map/i);
  await expect(page.locator("main pre.code")).toHaveCount(0);
});

test("chapter text is readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(page.locator("#common-terms")).toBeVisible();
    await expect(page.locator("#terminology-map")).toBeVisible();
    await expect(page.locator("main h1")).toHaveText("What an AI engineer does");
  } finally {
    await context.close();
  }
});
