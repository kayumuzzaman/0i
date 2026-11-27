import { expect, test } from "./fixtures";

const CHAPTER = "chapters/07-calling-models.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`cache editor shows hits, writes and cost from disk at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);
    const editor = page.locator("#cache-editor");
    const status = editor.locator("[data-cache-status]");
    const rows = editor.locator("tbody tr");
    await expect(rows).toHaveCount(5);
    // Nothing edited: the whole cached prefix is read; only the new question is uncached.
    await expect(status).toContainText("Cache hit: 8,500 tokens read");
    await expect(editor.locator("[data-cache-cost]")).toHaveText("$0.97 per 1,000 requests (without caching: $17.12)");
    await expect(rows.nth(0).locator("td").nth(1)).toHaveText("read");
    await expect(rows.nth(4).locator("td").nth(1)).toHaveText("uncached");

    // Swapping the document keeps the tools + system prefix.
    await editor.getByLabel("Swap the reference document").check();
    await expect(status).toContainText("Partial hit: 2,100 tokens read, 6,400 written");
    await expect(rows.nth(1).locator("td").nth(1)).toHaveText("read");
    await expect(rows.nth(2).locator("td").nth(1)).toHaveText("written");

    // An edit earlier in the prefix wins, and a miss costs more than not caching.
    await editor.getByLabel("Edit the system prompt").check();
    await expect(status).toContainText("Cache miss: 0 tokens read, 8,500 written");
    await expect(editor.locator("[data-cache-cost]")).toHaveText("$21.37 per 1,000 requests (without caching: $17.12)");

    await editor.getByRole("button", { name: "Reset cache editor" }).click();
    await expect(status).toContainText("Cache hit: 8,500 tokens read");
    await editor.getByLabel("More than 5 minutes since request 1").check();
    await expect(status).toContainText("Cache miss: 0 tokens read, 8,500 written");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("stream viewer steps through each provider's events by keyboard", async ({ page }) => {
  await page.goto(CHAPTER);
  const viewer = page.locator("#stream-viewer");
  const position = viewer.locator("[data-stream-position]");
  const text = viewer.locator("[data-stream-text]");
  await expect(position).toContainText("Event 0 of");
  await viewer.getByLabel("Wire format").selectOption("openai");
  const next = viewer.getByRole("button", { name: "Next event" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(position).toContainText("Event 1 of 16");
  await expect(viewer.locator("[data-stream-raw]")).toContainText("event: response.created");
  for (let i = 0; i < 7; i += 1) await page.keyboard.press("Enter");
  await expect(viewer.locator("[data-stream-raw]")).toContainText("response.output_text.delta");
  await expect(text).toHaveText("Pinning a model ID");
  await viewer.getByRole("button", { name: "Last event" }).click();
  await expect(text).toHaveText("Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model.");
  await expect(viewer.locator("[data-stream-chunk]")).toContainText('"stopReason": "stop"');
  await viewer.getByRole("button", { name: "Previous event" }).click();
  await expect(position).toContainText("Event 15 of 16");
  await viewer.getByLabel("Wire format").selectOption("gemini");
  await expect(position).toContainText("Event 0 of 15");
  await expect(text).toHaveText("");
});

test("stream viewer explains a mid-stream error after HTTP 200", async ({ page }) => {
  await page.goto(CHAPTER);
  const viewer = page.locator("#stream-viewer");
  await viewer.getByLabel("Wire format").selectOption("anthropic-overloaded");
  await viewer.getByRole("button", { name: "Last event" }).click();
  await expect(viewer.locator("[data-stream-raw]")).toContainText("overloaded_error");
  await expect(viewer.locator("[data-stream-note]")).toContainText("after the HTTP 200");
});

test("stream viewer shows each provider's output cap cut-off as length", async ({ page }) => {
  await page.goto(CHAPTER);
  const viewer = page.locator("#stream-viewer");
  // Claude's max_tokens, OpenAI's max_output_tokens and Chat Completions'
  // length all mean the same thing, so each one must be steppable.
  await viewer.getByLabel("Wire format").selectOption("anthropic-length");
  await viewer.getByRole("button", { name: "Last event" }).click();
  await expect(viewer.locator("[data-stream-chunk]")).toContainText('"stopReason": "length"');
  await expect(viewer.locator("[data-stream-chunk]")).toContainText('"providerStopReason": "max_tokens"');
  await viewer.getByLabel("Wire format").selectOption("openai-incomplete");
  await viewer.getByRole("button", { name: "Last event" }).click();
  await expect(viewer.locator("[data-stream-chunk]")).toContainText('"stopReason": "length"');
});

test("stream viewer yields a tool call only when its block is complete", async ({ page }) => {
  await page.goto(CHAPTER);
  const viewer = page.locator("#stream-viewer");
  await viewer.getByLabel("Wire format").selectOption("anthropic-tool");
  const next = viewer.getByRole("button", { name: "Next event" });
  for (let i = 0; i < 8; i += 1) await next.click();
  await expect(viewer.locator("[data-stream-chunk]")).toContainText("nothing");
  await next.click();
  await expect(viewer.locator("[data-stream-chunk]")).toContainText('"type": "tool_call"');
  await expect(viewer.locator("[data-stream-chunk]")).toContainText("lookup_model");
  await viewer.getByRole("button", { name: "Last event" }).click();
  await expect(viewer.locator("[data-stream-chunk]")).toContainText('"stopReason": "tool_calls"');
  await viewer.getByRole("button", { name: "Start over" }).click();
  await expect(viewer.locator("[data-stream-position]")).toContainText("Event 0 of 11");
});

test("raw event panels are keyboard-focusable scroll regions", async ({ page }) => {
  await page.goto(CHAPTER);
  for (const selector of ["#stream-viewer [data-stream-raw]", "#stream-viewer [data-stream-chunk]"]) {
    await expect(page.locator(selector)).toHaveAttribute("tabindex", "0");
  }
  for (const region of await page.locator("main .table-scroll").all()) {
    await expect(region).toHaveAttribute("tabindex", "0");
  }
});

test("exercise hints are exclusive", async ({ page }) => {
  await page.goto(CHAPTER);
  const hints = page.locator('details[name="hints-07-3"]');
  await hints.nth(0).locator("summary").click();
  await expect(hints.nth(0)).toHaveAttribute("open", "");
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
});

test("without JavaScript the playgrounds explain themselves and code shows in both languages", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(page.locator("#cache-editor [data-cache-status]")).toContainText("Enable JavaScript");
    await expect(page.locator("#stream-viewer [data-stream-note]")).toContainText("Enable JavaScript");
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
  } finally {
    await context.close();
  }
});
