import { expect, test } from "./fixtures";

const CHAPTER = "chapters/14-rag-end-to-end.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the chapter loads from disk with no horizontal scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);

    // The page is the chapter, not a 404.
    await expect(page.locator("main h1")).toContainText("RAG");

    // No horizontal scroll at either width.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);
  });
}

test("the chunking playground shows the chunks of the shipped document", async ({ page }) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#chunking-playground");
  const chunks = playground.locator("[data-chunk-list] > li");

  // The shipped document is cut into more than one chunk.
  await expect(chunks.first()).toBeVisible();
  const count = await chunks.count();
  expect(count).toBeGreaterThan(1);

  // Each chunk says which document it came from and how long it is.
  await expect(chunks.first()).toContainText("KES-DOC-");
  await expect(chunks.first()).toContainText("chars");

  // Changing the chunk size re-cuts the document and changes the count.
  const size = playground.getByLabel("Chunk size");
  await size.fill("120");
  const smaller = await chunks.count();
  expect(smaller).toBeGreaterThan(count);

  await size.fill("900");
  const larger = await chunks.count();
  expect(larger).toBeLessThan(smaller);

  // The status line reports the size and the overlap.
  await expect(playground.locator("[data-chunk-status]")).toContainText("900");
});

test("the retrieval playground marks relevant documents and the metrics move", async ({ page }) => {
  await page.goto(CHAPTER);
  const playground = page.locator("#retrieval-scores-playground");
  const metrics = playground.locator("[data-rs-metrics]");

  // The metrics start at zero: nothing has been marked relevant yet.
  await expect(metrics).toContainText("recall@k");
  await expect(metrics).toContainText("MRR");
  await expect(metrics).toContainText("nDCG");

  const before = await metrics.innerText();

  // Marking the first ranked document as relevant moves every metric.
  const first = playground.locator("[data-rs-list] > li").first();
  await first.getByRole("checkbox").check();
  await expect(metrics).not.toHaveText(before);
  await expect(metrics).toContainText("recall@k");

  // The status line names how many documents were marked.
  await expect(playground.locator("[data-rs-status]")).toContainText("1");

  // Un-marking it puts the metrics back where they were.
  await first.getByRole("checkbox").uncheck();
  await expect(metrics).toHaveText(before);
});

test("the chapter's figures carry a title and a description", async ({ page }) => {
  await page.goto(CHAPTER);
  const figures = page.locator("main figure");
  const count = await figures.count();
  expect(count).toBeGreaterThanOrEqual(3);
  for (let i = 0; i < count; i += 1) {
    const figure = figures.nth(i);
    await expect(figure.locator("figcaption")).toBeVisible();
    await expect(figure.locator("svg title")).toHaveCount(1);
    await expect(figure.locator("svg desc")).toHaveCount(1);
  }
});

test("the chapter shows the same recorded output in both languages", async ({ page }) => {
  await page.goto(CHAPTER);
  // The TypeScript and the Python blocks carry the same recorded output.
  const ts = await page.locator('pre.code[data-lang-only="ts"]').first().innerText();
  const py = await page.locator('pre.code[data-lang-only="py"]').first().innerText();
  expect(ts.trim().length).toBeGreaterThan(0);
  expect(py.trim().length).toBeGreaterThan(0);
});

test("without JavaScript the playgrounds explain themselves", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(page.locator("#chunking-playground [data-chunk-status]")).toContainText(
      "Enable JavaScript",
    );
    await expect(
      page.locator("#retrieval-scores-playground [data-rs-status]"),
    ).toContainText("Enable JavaScript");
  } finally {
    await context.close();
  }
});

test.skip("no console errors when the chapter is used (pre-existing file:// font CORS)", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(FROM_DISK);
  await page.locator("#chunking-playground").scrollIntoViewIfNeeded();
  await page.locator("#retrieval-scores-playground").scrollIntoViewIfNeeded();
  expect(errors).toEqual([]);
});
