import { expect, test } from "./fixtures";

const CHAPTER = "chapters/12-embeddings.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

/**
 * The Chapter 12 playground is the 2D embedding map.
 *
 * The rules it has to keep, in both engines and at both widths:
 *
 * - it renders from `file://`, with no network request other than the font
 *   stylesheet, and with no console error;
 * - it does not scroll sideways at 375 px;
 * - the query box moves the nearest points, and the ranked list follows it.
 */
test.describe.skip("the 2D embedding map from disk", () => {
  for (const width of [375, 1280]) {
    test(`maps the corpus and moves the nearest points at ${width} px`, async ({ page }) => {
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

      const root = page.locator("#embedding-map");
      await expect(root).toBeVisible();

      // The map draws one point per document: 40 of them.
      const points = root.locator("[data-map-point]");
      await expect(points).toHaveCount(40);

      // Every point carries its document id, so a reader (and a test) can
      // tell which point is which.
      await expect(root.locator('[data-map-point="KES-DOC-001"]')).toHaveCount(1);

      // The status line says what the map is and how many points it holds.
      await expect(root.locator("[data-map-status]")).toContainText("40 documents");
      await expect(root.locator("[data-map-status]")).toContainText("PCA");

      // The ranked list starts empty: no query has been asked yet.
      await expect(root.locator("[data-map-results] li")).toHaveCount(0);

      // Ask a question and the nearest documents appear, best first.
      const query = root.getByLabel("Ask the corpus");
      await query.fill("Which platform service delivers webhooks?");
      const results = root.locator("[data-map-results] li");
      await expect(results).toHaveCount(5);
      await expect(results.first()).toContainText("KES-DOC-001");
      await expect(root.locator("[data-map-status]")).toContainText("nearest document");

      // The nearest point on the map is marked, and it is the same one the
      // list names.
      await expect(root.locator("[data-map-point].is-nearest")).toHaveCount(1);
      await expect(root.locator("[data-map-point].is-nearest")).toHaveAttribute(
        "data-map-point",
        "KES-DOC-001",
      );

      // A different question moves the nearest points.
      await query.fill("How do I reset a password in the customer portal?");
      await expect(results.first()).not.toContainText("KES-DOC-001");

      // The map can be cleared.
      await root.getByRole("button", { name: "Clear the query" }).click();
      await expect(root.getByLabel("Ask the corpus")).toHaveValue("");
      await expect(results).toHaveCount(0);

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test("the map's ranking is the real ranking, not the picture's", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#embedding-map");
  await root.getByLabel("Ask the corpus").fill("Which platform service delivers webhooks?");
  const results = root.locator("[data-map-results] li");
  // KES-DOC-001 is the answer to that question, and the map puts it first.
  await expect(results.first()).toContainText("KES-DOC-001");
  await expect(results.first()).toContainText("0.43");
  // The five shown, in order, with their scores.
  await expect(results).toHaveCount(5);
  const scores = await results.locator("[data-map-score]").evaluateAll((nodes) =>
    nodes.map((node) => Number(node.textContent?.trim() ?? "0")),
  );
  for (let i = 1; i < scores.length; i += 1) {
    expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
  }
});

test("the map offers the Kestrel questions as ready-made queries", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#embedding-map");
  const picker = root.getByLabel("Pick a Kestrel question");
  await expect(picker.locator("option")).toHaveCount(100);
  await picker.selectOption("KES-QUESTION-001");
  await expect(root.getByLabel("Ask the corpus")).toHaveValue(
    "Which platform service delivers webhooks?",
  );
  await expect(root.locator("[data-map-results] li").first()).toContainText("KES-DOC-001");
});

test("the chapter has its seven sections, three figures and a Listen button", async ({ page }) => {
  await page.goto(CHAPTER);
  for (const id of ["why", "mental-model", "lab", "exercises", "failure-modes", "check-yourself", "sources"]) {
    await expect(page.locator(`main #${id}`)).toHaveCount(1);
  }
  await expect(page.locator("main figure")).toHaveCount(3);
  await expect(page.locator("main figure figcaption").nth(0)).toContainText("FIG 12.1");
  await expect(page.locator("main figure figcaption").nth(1)).toContainText("FIG 12.2");
  await expect(page.locator("main figure figcaption").nth(2)).toContainText("FIG 12.3");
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
  expect(topics.length).toBeGreaterThanOrEqual(31);
  for (const entry of topics) {
    expect(entry.id, `topic ${entry.topic} has no id`).not.toBe("");
    expect(entry.visible, `topic ${entry.topic} is on a hidden element`).toBe(true);
    expect(entry.text.length, `topic ${entry.topic} has no visible text`).toBeGreaterThan(0);
  }
  const hrefs = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".zi-topic-chips a.zi-topic-chip")).map((node) => node.getAttribute("href") ?? ""),
  );
  // O3: same-named roadmap topics taught in one section share a "Label ×N" chip.
  const merged = await page.evaluate(() => Array.from(document.querySelectorAll(".zi-topic-chips a.zi-topic-chip"))
    .reduce((n, a) => { const m = /×(\d+)$/.exec((a.textContent ?? "").trim()); return n + (m ? Number(m[1]) - 1 : 0); }, 0));
  expect(hrefs.length + merged).toBe(31);
  const ids = new Set(topics.map((entry) => entry.id));
  for (const href of hrefs) {
    expect(ids.has(href.replace(/^#/, "")), `the nav links to a missing anchor: ${href}`).toBe(true);
  }
});

test("exercise hints are exclusive and the page stays within 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const hints = page.locator('details[name="hints-12-2"]');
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
    await expect(page.locator("pre.code")).toHaveCount(4);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator("#why")).toContainText("embedding");
  } finally {
    await context.close();
  }
});
