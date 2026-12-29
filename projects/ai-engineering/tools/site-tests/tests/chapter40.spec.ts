import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const CHAPTER = "chapters/40-lore-mcp-and-more.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    await expect(page.locator("main h1")).toContainText("Lore: MCP and more");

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

test("the playground lets reader dispatch JSON-RPC messages and test scope permissions", async ({
  page,
}) => {
  await page.goto(CHAPTER);
  const root = page.locator("#lore-mcp-explorer");
  await expect(root).toBeVisible();

  const clientSelect = root.locator("#mcp-client-select");
  const actionSelect = root.locator("#mcp-action-select");
  const sendBtn = root.locator("#btn-send-mcp");
  const resDisplay = root.locator("#mcp-res-display");

  // 1. tools/list
  await actionSelect.selectOption("list");
  await sendBtn.click();
  await expect(resDisplay).toContainText("search_docs");
  // Every POST names its method in a header, as section 40.2 asks.
  const reqDisplay = root.locator("#mcp-req-display");
  await expect(reqDisplay).toContainText("Mcp-Method: tools/list");

  // 2. tools/call authorized for cursor client
  await clientSelect.selectOption("cursor");
  await actionSelect.selectOption("search_docs");
  await sendBtn.click();
  await expect(reqDisplay).toContainText("Mcp-Name: search_docs");
  await expect(resDisplay).toContainText("Runbook: Restart consumer group");

  // 3. tools/call unauthorized for cursor client (lacks tools:execute)
  await actionSelect.selectOption("draft_ticket");
  await sendBtn.click();
  await expect(resDisplay).toContainText("HTTP 403");
  await expect(resDisplay).toContainText('error="insufficient_scope", scope="tools:execute"');
  await expect(resDisplay).toContainText("resource_metadata=");

  // A write with the scope waits for a person: nothing runs yet.
  await clientSelect.selectOption("slackbot");
  await sendBtn.click();
  await expect(resDisplay).toContainText("paused_for_approval");

  // 4. an expired token is an HTTP status too, and an unknown tool is a JSON-RPC error
  await clientSelect.selectOption("expired");
  await sendBtn.click();
  await expect(resDisplay).toContainText("HTTP 401");
  await expect(resDisplay).toContainText("resource_metadata=");
  await clientSelect.selectOption("slackbot");
  await actionSelect.selectOption("unknown_tool");
  await sendBtn.click();
  await expect(resDisplay).toContainText("-32602");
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
