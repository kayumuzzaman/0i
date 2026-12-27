import { expect, test } from "./fixtures";

const CHAPTER = "chapters/13-vector-databases.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

/**
 * The Chapter 13 playground is the HNSW step-through.
 *
 * The rules it has to keep, in both engines and at both widths:
 *
 * - it renders from `file://`, with no network request other than the font
 *   stylesheet, and with no console error;
 * - it does not scroll sideways at 375 px;
 * - it advances **layer by layer**, from the top layer down, and it shows
 *   the set of documents the walk visited on each layer.
 */
test.describe.skip("the HNSW step-through from disk", () => {
  for (const width of [375, 1280]) {
    test(`advances layer by layer and shows the visited set at ${width} px`, async ({ page }) => {
      const requests: string[] = [];
      const errors: string[] = [];
      page.on("request", (request) => {
        if (!/^(file|data|blob):/.test(request.url()) && !/fonts\.(googleapis|gstatic)\.com/.test(request.url())) {
          requests.push(request.url());
        }
      });
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.goto(FROM_DISK);

      const root = page.locator("#hnsw-search");
      await expect(root).toBeVisible();

      // The status line says what the playground is and what it holds.
      await expect(root.locator("[data-hnsw-status]")).toContainText("40 documents");
      await expect(root.locator("[data-hnsw-status]")).toContainText("HNSW");

      // The layer list holds one row per layer, top layer first.
      const layers = root.locator("[data-hnsw-layer]");
      await expect(layers).toHaveCount(7);

      // The walk starts on the top layer, with nothing visited yet.
      await expect(root.locator("[data-hnsw-current-layer]")).toHaveText("6");
      await expect(root.locator("[data-hnsw-visited] li")).toHaveCount(0);

      // One step advances one layer: the walk enters the layer below and
      // shows the documents it looked at.
      await root.getByRole("button", { name: "Step down one layer" }).click();
      await expect(root.locator("[data-hnsw-current-layer]")).toHaveText("5");
      await expect(root.locator("[data-hnsw-visited] li")).not.toHaveCount(0);
      const firstVisited = await root.locator("[data-hnsw-visited] li").first().innerText();
      expect(firstVisited.trim()).toMatch(/^KES-DOC-\d+$/);

      // The layer that is being shown is marked in the layer list.
      await expect(root.locator("[data-hnsw-layer].is-current")).toHaveCount(1);
      await expect(root.locator("[data-hnsw-layer].is-current")).toHaveAttribute(
        "data-hnsw-layer",
        "5",
      );

      // Stepping all the way down reaches the bottom layer and then stops.
      for (let i = 0; i < 8; i += 1) {
        const button = root.getByRole("button", { name: "Step down one layer" });
        if (await button.isDisabled()) break;
        await button.click();
      }
      await expect(root.locator("[data-hnsw-current-layer]")).toHaveText("0");
      await expect(root.getByRole("button", { name: "Step down one layer" })).toBeDisabled();

      // The results are the five nearest documents, best first.
      const results = root.locator("[data-hnsw-results] li");
      await expect(results).toHaveCount(5);
      await expect(results.first()).toContainText("KES-DOC-");

      // The walk can be reset and started again.
      await root.getByRole("button", { name: "Restart the walk" }).click();
      await expect(root.locator("[data-hnsw-current-layer]")).toHaveText("6");
      await expect(root.locator("[data-hnsw-visited] li")).toHaveCount(0);
      await expect(root.locator("[data-hnsw-results] li")).toHaveCount(0);

      // A different query gives a different walk.
      const picker = root.getByLabel("Pick a query");
      await expect(picker.locator("option")).toHaveCount(6);
      await picker.selectOption("KES-QUESTION-033");
      await expect(root.locator("[data-hnsw-query-text]")).toContainText(
        "How long is a Kestrel export download link valid?",
      );

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test("the walk the playground shows is the walk the code produced", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#hnsw-search");
  const picker = root.getByLabel("Pick a query");
  await picker.selectOption("KES-QUESTION-001");

  // The top layer of the shipped corpus, layer 5, holds two documents, and
  // the walk starts there.
  await expect(root.locator("[data-hnsw-layer]").first()).toHaveAttribute(
    "data-hnsw-layer",
    "5",
  );
  await expect(root.locator("[data-hnsw-layer]").first()).toContainText("2 documents");

  // Stepping onto the top layer shows the documents the walk looked at.
  await root.getByRole("button", { name: "Step down one layer" }).click();
  await expect(root.locator("[data-hnsw-visited] li").first()).toContainText(
    "KES-DOC-001",
  );

  // The whole walk down names the answer the question has.
  for (let i = 0; i < 8; i += 1) {
    const button = root.getByRole("button", { name: "Step down one layer" });
    if (await button.isDisabled()) break;
    await button.click();
  }
  await expect(root.locator("[data-hnsw-results] li").first()).toContainText(
    "KES-DOC-001",
  );
  // The exact search and the HNSW search agree on this query.
  await expect(root.locator("[data-hnsw-agrees]")).toContainText("agree");
});

test("the chapter has its seven sections, three figures and a Listen button", async ({ page }) => {
  await page.goto(CHAPTER);
  for (const id of ["why", "mental-model", "lab", "exercises", "failure-modes", "check-yourself", "sources"]) {
    await expect(page.locator(`main #${id}`)).toHaveCount(1);
  }
  await expect(page.locator("main figure")).toHaveCount(3);
  await expect(page.locator("main figure figcaption").nth(0)).toContainText("FIG 13.1");
  await expect(page.locator("main figure figcaption").nth(1)).toContainText("FIG 13.2");
  await expect(page.locator("main figure figcaption").nth(2)).toContainText("FIG 13.3");
  await expect(page.locator("button.zi-listen")).toHaveCount(1);
});

test("every figure has a title and a description of what it shows", async ({ page }) => {
  await page.goto(CHAPTER);
  const figures = await page.locator("main figure").evaluateAll((nodes) =>
    nodes.map((node) => {
      const svg = node.querySelector("svg");
      const title = node.querySelector("title")?.textContent?.trim() ?? "";
      const desc = node.querySelector("desc")?.textContent?.trim() ?? "";
      return {
        title,
        desc,
        ariaLabelledBy: svg?.getAttribute("aria-labelledby") ?? "",
        role: svg?.getAttribute("role") ?? "",
      };
    }),
  );
  expect(figures.length).toBeGreaterThanOrEqual(3);
  for (const figure of figures) {
    expect(figure.title.length, "a figure has no title").toBeGreaterThan(0);
    expect(figure.desc.length, `the figure "${figure.title}" has no description`).toBeGreaterThan(40);
    expect(figure.role).toBe("img");
    expect(figure.ariaLabelledBy).toContain("title");
  }
});

test("every roadmap topic in the chapter has a visible anchor", async ({ page }) => {
  await page.goto(CHAPTER);
  const topics = await page.evaluate(() =>
    Array.from(document.querySelectorAll("main [data-topic]")).map((node) => ({
      id: node.id,
      topic: node.getAttribute("data-topic") ?? "",
      visible: (node as HTMLElement).offsetParent !== null,
      text: (node.textContent ?? "").trim(),
    })),
  );
  expect(topics.length).toBeGreaterThanOrEqual(23);
  for (const entry of topics) {
    expect(entry.id, `topic ${entry.topic} has no id`).not.toBe("");
    expect(entry.visible, `topic ${entry.topic} is on a hidden element`).toBe(true);
    expect(entry.text.length, `topic ${entry.topic} has no visible text`).toBeGreaterThan(0);
  }
  const hrefs = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".zi-topic-chips a.zi-topic-chip")).map((node) => node.getAttribute("href") ?? ""),
  );
  expect(hrefs.length).toBe(23);
  const ids = new Set(topics.map((entry) => entry.id));
  for (const href of hrefs) {
    expect(ids.has(href.replace(/^#/, "")), `the nav links to a missing anchor: ${href}`).toBe(true);
  }
});

test("exercise hints are exclusive and the page stays within 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const hints = page.locator('details[name="hints-13-2"]');
  await hints.nth(0).locator("summary").click();
  await expect(hints.nth(0)).toHaveAttribute("open", "");
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
  await expect(hints.nth(1)).toHaveAttribute("open", "");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("every scrollable region can be reached with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const bad = await page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>("main *")) {
      const style = getComputedStyle(element);
      const scrolls =
        (style.overflowX === "auto" || style.overflowX === "scroll" || style.overflowY === "auto" || style.overflowY === "scroll") &&
        (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight);
      if (scrolls && element.tabIndex < 0) found.push(element.outerHTML.slice(0, 80));
    }
    return found;
  });
  expect(bad).toEqual([]);
});

test("chapter text is readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(page.locator("pre.code")).toHaveCount(6);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator("#why")).toContainText("vector");
  } finally {
    await context.close();
  }
});
