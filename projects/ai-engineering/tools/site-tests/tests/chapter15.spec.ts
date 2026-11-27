import { expect, test } from "./fixtures";

const CHAPTER = "chapters/15-advanced-rag.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

/**
 * The reranker playground: the plain vector search's ranking next to the
 * pinned cross-encoder's ranking, for the same ten candidates.
 *
 * The whole point is that the reader can *see* the reranker move a relevant
 * document up. So the test asserts two things: that both rankings are on the
 * page, and that they are not the same list.
 */
test.describe.skip("the reranker playground from disk", () => {
  for (const width of [375, 1280]) {
    test(`shows the ranking before and after at ${width} px`, async ({ page }) => {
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

      const root = page.locator("#reranker-playground");
      await expect(root).toBeVisible();

      // The controls: a question to pick, and a top-k to trim the list with.
      const question = root.locator("#reranker-question");
      await expect(question).toBeVisible();
      // Every one of the 100 labelled questions is offered.
      await expect(question.locator("option")).toHaveCount(100);

      const topK = root.locator("#reranker-topk");
      await expect(topK).toBeVisible();
      await expect(root.locator("[data-rr-topk-value]")).toHaveText("5");

      // The two rankings. Both are populated, and both have ten rows before
      // the reader touches the top-k slider.
      const before = root.locator("[data-rr-before] tr");
      const after = root.locator("[data-rr-after] tr");
      await expect(before).toHaveCount(5);
      await expect(after).toHaveCount(5);

      // The status line says what the reranker did, in words.
      const status = root.locator("[data-rr-status]");
      await expect(status).toBeVisible();
      await expect(status).toContainText("changed rank");

      // The two lists are not the same list: the reranker moved something.
      const beforeTitles = await before.locator("td:nth-child(2)").allInnerTexts();
      const afterTitles = await after.locator("td:nth-child(2)").allInnerTexts();
      expect(beforeTitles.length).toBeGreaterThan(0);
      expect(afterTitles.length).toBeGreaterThan(0);
      expect(afterTitles.join("|")).not.toBe(beforeTitles.join("|"));

      // The scores come down each list.
      const afterScores = await after.locator("td:nth-child(3)").allInnerTexts();
      const numbers = afterScores.map((value) => Number(value));
      for (let i = 1; i < numbers.length; i += 1) {
        expect(numbers[i]).toBeLessThanOrEqual(numbers[i - 1] ?? 0);
      }

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test("the reranker changes the ranking when the question changes", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#reranker-playground");
  const question = root.locator("#reranker-question");

  // Pick a question whose recorded reranking moved the relevant document.
  const options = await question.locator("option").evaluateAll((nodes) =>
    nodes.map((node) => (node as HTMLOptionElement).value),
  );
  expect(options.length).toBe(100);

  const status = root.locator("[data-rr-status]");
  const first = await status.innerText();

  // Choose a different question and the summary changes with it.
  await question.selectOption(options[options.length - 1] ?? "");
  await expect(status).not.toHaveText(first);

  // And the top-k slider trims both lists to the same length.
  await root.locator("#reranker-topk").fill("3");
  await expect(root.locator("[data-rr-topk-value]")).toHaveText("3");
  await expect(root.locator("[data-rr-before] tr")).toHaveCount(3);
  await expect(root.locator("[data-rr-after] tr")).toHaveCount(3);
});

test("the relevant documents are marked in both rankings", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#reranker-playground");
  // At least one relevant document is marked, and it is marked in both tables.
  const relevant = root.locator("tr.rr-relevant");
  expect(await relevant.count()).toBeGreaterThan(0);
  await expect(root.locator("[data-rr-before] tr.rr-relevant")).toHaveCount(
    await root.locator("[data-rr-after] tr.rr-relevant").count(),
  );
});

test("the playground can be reset", async ({ page }) => {
  await page.goto(CHAPTER);
  const root = page.locator("#reranker-playground");
  await root.locator("#reranker-topk").fill("10");
  await expect(root.locator("[data-rr-topk-value]")).toHaveText("10");
  await root.getByRole("button", { name: /Reset/ }).click();
  await expect(root.locator("[data-rr-topk-value]")).toHaveText("5");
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
  expect(topics.length).toBeGreaterThanOrEqual(18);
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
  expect(hrefs.length + merged).toBe(18);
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
  await expect(page.locator("main figure figcaption").nth(0)).toContainText("FIG 15.1");
  await expect(page.locator("main figure figcaption").nth(1)).toContainText("FIG 15.2");
  await expect(page.locator("main figure figcaption").nth(2)).toContainText("FIG 15.3");
  await expect(page.locator("button.zi-listen")).toHaveCount(1);
  await expect(page.locator("button.zi-listen")).toHaveText("Listen");
});

test("the page names the shared layer, not a private copy", async ({ page }) => {
  await page.goto(CHAPTER);
  const text = await page.locator("main").innerText();
  expect(text).toContain("shared/retrieval");
  expect(text).toContain("shared/metrics");
});

test("exercise hints are exclusive and the page stays within 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(FROM_DISK);
  const hints = page.locator('details[name="hints-15-1"]');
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
    await expect(page.locator("pre.code")).toHaveCount(2);
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
    await expect(page.locator("#why")).toContainText("rerank");
  } finally {
    await context.close();
  }
});
