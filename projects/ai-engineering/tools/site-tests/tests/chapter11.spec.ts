import { expect, test } from "./fixtures";

const CHAPTER = "chapters/11-context-engineering-and-memory.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.describe.skip("the context packer from disk", () => {
  for (const width of [375, 1280]) {
    test(`packs the window and names what it dropped at ${width} px`, async ({ page }) => {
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

      const root = page.locator("#context-packer");
      await expect(root).toBeVisible();

      // The default budget is 80 with a 12-token reserve, so the effective
      // budget is 68. The system section is 31 tokens, and every source is
      // counted with the shared rule ceil(utf8 bytes / 4).
      await expect(root.locator("[data-packer-list] li")).toHaveCount(5);
      await expect(root.locator("[data-packer-summary]")).toContainText("System section 31 tokens");
      await expect(root.locator("[data-packer-summary]")).toContainText("3 of 5 sources");
      await expect(root.locator("[data-packer-summary]")).toContainText("62 tokens used of 80");

      // The two that did not fit are named, with the reason.
      const dropped = root.locator("[data-packer-dropped]");
      await expect(dropped).toContainText("Earlier turns — dropped: reserve (11 tokens)");
      await expect(dropped).toContainText("Retrieved document — dropped: reserve (12 tokens)");

      // And the kept ones are marked as kept.
      const kept = root.locator("[data-packer-row], .packer-row-kept");
      await expect(kept.filter({ hasText: "The user's question" })).toContainText("kept");
      await expect(kept.filter({ hasText: "User profile" })).toContainText("kept");

      // Spending the reserve changes the fate of one source: the earlier
      // turns come back, and the document is now over the budget.
      await root.getByLabel("Reserve (tokens)").fill("0");
      await expect(root.locator("[data-packer-summary]")).toContainText("4 of 5 sources");
      await expect(root.locator("[data-packer-summary]")).toContainText("73 tokens used of 80");
      await expect(dropped).toContainText("Retrieved document — dropped: budget (12 tokens)");
      await expect(dropped).not.toContainText("Earlier turns — dropped");

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test("the packer's arithmetic adds up on paper", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#context-packer");
  await root.getByLabel("Budget (tokens)").fill("100");
  await root.getByLabel("Reserve (tokens)").fill("0");
  // 31 for the system section, plus 8 + 6 + 17 + 11 + 12 for the sources.
  await expect(root.locator("[data-packer-summary]")).toContainText("85 tokens used of 100");
  await expect(root.locator("[data-packer-dropped]")).toContainText("Nothing was dropped.");
});

test("the given order packs the sources in the order they were passed in", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#context-packer");
  await root.getByLabel("Budget (tokens)").fill("80");
  await root.getByLabel("Reserve (tokens)").fill("12");
  await root.getByLabel("Try sources in").selectOption("given");
  // In the given order the tool result is tried last, and it does not fit.
  await expect(root.locator("[data-packer-dropped]")).toContainText("Tool result — dropped: budget (17 tokens)");
  await expect(root.locator("[data-packer-summary]")).toContainText("68 tokens used of 80");
});

test("the packer can be reset", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#context-packer");
  // 45 tokens with the default 12-token reserve leaves 33, and the system
  // section is 31, so nothing fits.
  await root.getByLabel("Budget (tokens)").fill("45");
  await expect(root.locator("[data-packer-summary]")).toContainText("0 of 5 sources");
  await root.getByRole("button", { name: "Reset the packer" }).click();
  await expect(root.getByLabel("Budget (tokens)")).toHaveValue("80");
  await expect(root.getByLabel("Reserve (tokens)")).toHaveValue("12");
  await expect(root.locator("[data-packer-summary]")).toContainText("3 of 5 sources");
});

test.describe.skip("the memory viewer from disk", () => {
  for (const width of [375, 1280]) {
    test(`lists the facts and forgets one at ${width} px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.goto(FROM_DISK);

      const root = page.locator("#memory-viewer");
      await expect(root).toBeVisible();
      await expect(root.locator("[data-memory-list] li")).toHaveCount(5);
      await expect(root.locator("[data-memory-status]")).toContainText("5 memories shown");
      await expect(root.locator("[data-memory-status]")).toContainText("5 facts in the store");

      // Forgetting a fact really removes it: the row goes, and the store
      // count goes with it.
      const row = root.locator('[data-memory-id="mem-2"]');
      await expect(row).toContainText("Deploys on Friday afternoons, never on Monday.");
      await row.getByRole("button", { name: /Forget the memory/ }).click();
      await expect(root.locator('[data-memory-id="mem-2"]')).toHaveCount(0);
      await expect(root.locator("[data-memory-list] li")).toHaveCount(4);
      await expect(root.locator("[data-memory-status]")).toContainText("4 facts in the store");

      // The Forget button is reachable by keyboard and big enough to tap.
      const button = root.getByRole("button", { name: /Forget the memory/ }).first();
      await button.focus();
      await expect(button).toBeFocused();
      const box = await button.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    });
  }
});

test("the memory viewer filters by kind and ages facts out", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#memory-viewer");
  await root.getByLabel("Kind").selectOption("semantic");
  await expect(root.locator("[data-memory-list] li")).toHaveCount(3);
  await expect(root.locator("[data-memory-status]")).toContainText("3 memories shown of kind semantic");
  await root.getByLabel("Kind").selectOption("all");

  // The default limit is 14 days and "today" is 2026-11-21, so mem-1
  // (2026-11-04) is 17 days old and is aged out rather than dropped.
  await expect(root.locator("[data-memory-status]")).toContainText("1 aged out by the 14-day rule");
  await expect(root.locator('[data-memory-id="mem-1"]')).toHaveClass(/memory-row-aged/);
  await expect(root.locator('[data-memory-id="mem-1"]')).toContainText("17 days old");

  // The age is written in English: one day is "1 day old", two is "2 days old". "1 days old"
  // is not a thing.
  await expect(root.locator('[data-memory-id="mem-5"]')).toContainText("1 day old");
  await expect(root.locator('[data-memory-id="mem-5"]')).not.toContainText("1 days old");
  await expect(root.locator('[data-memory-id="mem-4"]')).toContainText("2 days old");

  // Ageing does not delete: the fact is still in the store.
  await expect(root.locator("[data-memory-status]")).toContainText("5 facts in the store");

  // A limit of 0 ages everything out.
  await root.getByLabel("Age out after (days)").fill("0");
  await expect(root.locator("[data-memory-status]")).toContainText("5 aged out by the 0-day rule");
  await expect(root.locator("[data-memory-status]")).toContainText("5 facts in the store");
});

test("the memory viewer can be reset", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#memory-viewer");
  await root.locator('[data-memory-id="mem-1"]').getByRole("button", { name: /Forget/ }).click();
  await expect(root.locator("[data-memory-list] li")).toHaveCount(4);
  await root.getByRole("button", { name: "Reset the viewer" }).click();
  await expect(root.locator("[data-memory-list] li")).toHaveCount(5);
  await expect(root.locator("[data-memory-status]")).toContainText("5 facts in the store");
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
  expect(topics.length).toBeGreaterThanOrEqual(44);
  for (const entry of topics) {
    expect(entry.id, `topic ${entry.topic} has no id`).not.toBe("");
    expect(entry.visible, `topic ${entry.topic} is on a hidden element`).toBe(true);
    expect(entry.text.length, `topic ${entry.topic} has no visible text`).toBeGreaterThan(0);
  }
  // Every link in the generated topics nav resolves to an anchor on the page.
  const hrefs = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".zi-topic-chips a.zi-topic-chip")).map((node) => node.getAttribute("href") ?? ""),
  );
  // O3: same-named roadmap topics taught in one section share a "Label ×N" chip.
  const merged = await page.evaluate(() => Array.from(document.querySelectorAll(".zi-topic-chips a.zi-topic-chip"))
    .reduce((n, a) => { const m = /×(\d+)$/.exec((a.textContent ?? "").trim()); return n + (m ? Number(m[1]) - 1 : 0); }, 0));
  expect(hrefs.length + merged).toBe(44);
  const ids = new Set(topics.map((entry) => entry.id));
  for (const href of hrefs) {
    expect(ids.has(href.replace(/^#/, "")), `the nav links to a missing anchor: ${href}`).toBe(true);
  }
});

test("the chapter has its seven sections, three figures and a Listen button", async ({ page }) => {
  await page.goto(CHAPTER);
  for (const id of ["why", "mental-model", "lab", "exercises", "failure-modes", "check-yourself", "sources"]) {
    await expect(page.locator(`main #${id}`)).toHaveCount(1);
  }
  await expect(page.locator("main figure")).toHaveCount(3);
  await expect(page.locator("main figure figcaption").nth(0)).toContainText("FIG 11.1");
  await expect(page.locator("main figure figcaption").nth(1)).toContainText("FIG 11.2");
  await expect(page.locator("main figure figcaption").nth(2)).toContainText("FIG 11.3");
  await expect(page.locator("button.zi-listen")).toHaveCount(1);
});

test("exercise hints are exclusive and the page stays within 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const hints = page.locator('details[name="hints-11-2"]');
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

// The page's own table of contents links to the section ids, and the search index points at
// the roadmap-topic anchors. They are two conventions for the same page, so both have to
// resolve: a reader who follows a search result and a reader who follows the contents list
// must both land on the right heading.
test("every anchor the page and the search index use resolves", async ({ page }) => {
  await page.goto(CHAPTER);

  const ids = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[id]")).map((node) => node.id),
  );
  const known = new Set(ids);

  // The page's own contents list.
  const tocHrefs = await page
    .locator('nav.zi-onpage[aria-label="On this page"] a')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(tocHrefs.length).toBeGreaterThan(10);
  for (const href of tocHrefs) {
    expect(href.startsWith("#"), `the contents list links outside the page: ${href}`).toBe(true);
    expect(known.has(href.slice(1)), `the contents list links to a missing anchor: ${href}`).toBe(true);
  }

  // The generated roadmap-topics list.
  const topicHrefs = await page
    .locator(".zi-topic-chips a.zi-topic-chip")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(topicHrefs.length).toBeGreaterThan(0);
  for (const href of topicHrefs) {
    expect(known.has(href.slice(1)), `the roadmap list links to a missing anchor: ${href}`).toBe(true);
  }

  // And the search index's own anchors for this chapter.
  //
  // The index holds one entry per section, plus one page-level entry for the text
  // before the first heading. That page-level entry has no anchor -- it points at
  // the chapter itself -- so it is the one entry that is allowed to be anchor-less.
  // Every other entry names a section, and a section without a resolvable anchor
  // would send a reader to the top of the page instead of the text they searched for.
  const indexed = await page.evaluate(async () => {
    const source = await (await fetch("../assets/data/search-data.js")).text();
    const data = JSON.parse(source.slice(source.indexOf("{"), source.lastIndexOf(";")));
    return data.entries
      .filter((entry: { url: string }) => entry.url.startsWith("chapters/11-context-engineering-and-memory.html"))
      .map((entry: { url: string; section: string }) => ({
        url: entry.url,
        section: entry.section,
        anchor: entry.url.split("#")[1] ?? "",
      }));
  });
  expect(indexed.length, "the search index has no entry for this chapter").toBeGreaterThan(0);

  const pageLevel = indexed.filter((entry) => entry.anchor === "");
  expect(
    pageLevel.length,
    "the search index has more than one entry without an anchor",
  ).toBe(1);
  expect(
    pageLevel[0].section,
    "the entry without an anchor names a section, so it needs one",
  ).toBe("");

  for (const entry of indexed) {
    if (entry.anchor === "") continue;
    expect(known.has(entry.anchor), `the search index points at a missing anchor: #${entry.anchor}`).toBe(true);
  }
});

test("chapter text is readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(page.locator("pre.code")).toHaveCount(4);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator("#why")).toContainText("context engineering");
  } finally {
    await context.close();
  }
});
