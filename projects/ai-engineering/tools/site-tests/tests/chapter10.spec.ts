import { expect, test } from "./fixtures";

const CHAPTER = "chapters/10-prompt-engineering.html";
const FROM_DISK = new URL(`../../../${CHAPTER}`, import.meta.url).href;

test.use({ reducedMotion: "reduce" });

for (const width of [375, 1280]) {
  test.skip(`the prompt builder re-counts the prompt from disk at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FROM_DISK);
    const builder = page.locator("#prompt-builder");
    const status = builder.locator("[data-pb-status]");
    const rows = builder.locator("[data-pb-sections] tr");

    // The recorded parts: six sections, 204 tokens at the shared builder's rule.
    await expect(rows).toHaveCount(6);
    await expect(builder.locator("[data-pb-tokens]")).toHaveText("204");
    await expect(builder.locator("[data-pb-cost]")).toHaveText("$0.000408");
    await expect(status).toContainText("6 sections, 204 tokens");

    // The sections come out in the shared builder's order.
    await expect(rows.nth(0).locator("th")).toHaveText("ROLE");
    await expect(rows.nth(1).locator("th")).toHaveText("TASK");
    await expect(rows.nth(2).locator("th")).toHaveText("CONTEXT");
    await expect(rows.nth(3).locator("th")).toHaveText("EXAMPLES");
    await expect(rows.nth(4).locator("th")).toHaveText("CONSTRAINTS");
    await expect(rows.nth(5).locator("th")).toHaveText("OUTPUT FORMAT");

    // Editing a part changes the count and the cost.
    await builder.getByLabel("Role").fill("You are the triage assistant for Kestrel.");
    await expect(builder.locator("[data-pb-tokens]")).not.toHaveText("204");
    await expect(status).toContainText("tokens, $");

    // Emptying every part leaves a prompt with no sections at all.
    for (const label of ["Role", "Task", "Context", "Examples", "Constraints", "Output format"]) {
      await builder.getByLabel(label).fill("");
    }
    await expect(rows).toHaveCount(0);
    await expect(builder.locator("[data-pb-tokens]")).toHaveText("0");
    await expect(status).toContainText("no sections");

    await builder.getByRole("button", { name: "Reset prompt builder" }).click();
    await expect(rows).toHaveCount(6);
    await expect(builder.locator("[data-pb-tokens]")).toHaveText("204");
    await expect(builder.locator("[data-pb-cost]")).toHaveText("$0.000408");

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("the confusion matrix playground shows the recorded matrix", async ({ page }) => {
  await page.goto(CHAPTER);
  const matrix = page.locator("#confusion-matrix");
  const body = matrix.locator("[data-cm-matrix]");
  // The header row names the three classes.
  await expect(body.locator("tr").nth(0).locator("th")).toHaveText([
    "actual \\ predicted",
    "bug",
    "feature-request",
    "question",
  ]);
  // The three rows are the true labels; the diagonal holds the correct answers.
  await expect(body.locator("tr").nth(1).locator("th")).toHaveText("bug");
  await expect(body.locator("tr").nth(1).locator("td")).toHaveText(["4", "0", "1"]);
  await expect(body.locator("tr").nth(2).locator("th")).toHaveText("feature-request");
  await expect(body.locator("tr").nth(2).locator("td")).toHaveText(["0", "4", "0"]);
  await expect(body.locator("tr").nth(3).locator("th")).toHaveText("question");
  await expect(body.locator("tr").nth(3).locator("td")).toHaveText(["0", "1", "2"]);
  // The diagonal cells -- the correct answers -- are marked; the rows are not.
  await expect(body.locator("tr.cm-diagonal")).toHaveCount(0);
  await expect(body.locator("td.cm-diagonal")).toHaveCount(3);
});

test("the threshold slider moves precision and recall", async ({ page }) => {
  await page.goto(CHAPTER);
  const matrix = page.locator("#confusion-matrix");
  const slider = matrix.getByLabel("Bug threshold");
  const status = matrix.locator("[data-cm-status]");

  // At 0.50 four of the five real bugs score above it, and nothing else does.
  await slider.fill("0.5");
  await expect(matrix.locator("[data-cm-threshold-value]")).toHaveText("0.50");
  await expect(status).toContainText("4 of 12 tickets are called a bug");
  await expect(status).toContainText("Precision 100.0%");
  await expect(status).toContainText("Recall 80.0%");

  // At 0.96 only the strongest bug is called one, and nothing else is.
  await slider.fill("0.96");
  await expect(status).toContainText("1 of 12 tickets are called a bug");
  await expect(status).toContainText("Precision 100.0%");
  await expect(status).toContainText("Recall 20.0%");

  // The sweep table marks the row the slider is on.
  await expect(matrix.locator("tr.cm-current")).toHaveCount(1);
  await expect(matrix.locator("tr.cm-current").first().locator("th")).toHaveText("0.96");

  await matrix.getByRole("button", { name: "Reset confusion matrix" }).click();
  await expect(matrix.locator("[data-cm-threshold-value]")).toHaveText("0.50");
});

// The slider's accessible name must not change with its value: a control whose name mutates is
// confusing in a control list, and a screen-reader user must hear the threshold the page shows
// rather than a raw 0-100 integer.
test("the threshold slider keeps a stable name and announces the threshold", async ({ page }) => {
  await page.goto(CHAPTER);
  const slider = page.locator("#cm-threshold");

  // The name is the label alone: the live readout sits outside it.
  await expect(slider).toHaveAccessibleName("Bug threshold");
  await expect(slider).toHaveAttribute("aria-valuetext", "0.50");

  await slider.fill("0.8");
  await expect(slider).toHaveAccessibleName("Bug threshold");
  await expect(slider).toHaveAttribute("aria-valuetext", "0.80");

  // The range itself is the threshold, 0 to 1, so the value a screen reader reads from the
  // native control is the number the page shows.
  await expect(slider).toHaveAttribute("min", "0");
  await expect(slider).toHaveAttribute("max", "1");
  await expect(slider).toHaveAttribute("step", "0.01");
  await expect(slider).toHaveValue("0.8");
});

test("the playground tables are keyboard-focusable scroll regions", async ({ page }) => {
  await page.goto(CHAPTER);
  for (const region of await page.locator("main .table-scroll").all()) {
    await expect(region).toHaveAttribute("tabindex", "0");
  }
  await expect(page.locator("#prompt-builder [data-pb-preview]")).toHaveAttribute("tabindex", "0");
});

test("exercise hints are exclusive", async ({ page }) => {
  await page.goto(CHAPTER);
  const hints = page.locator('details[name="hints-10-2"]');
  await hints.nth(0).locator("summary").click();
  await expect(hints.nth(0)).toHaveAttribute("open", "");
  await hints.nth(1).locator("summary").click();
  await expect(hints.nth(0)).not.toHaveAttribute("open", "");
});

test("every roadmap topic this chapter teaches has a visible anchor", async ({ page }) => {
  await page.goto(CHAPTER);
  const anchors = await page.evaluate(() => {
    const found: { id: string; visible: boolean; text: string }[] = [];
    for (const el of document.querySelectorAll("main [data-topic]")) {
      found.push({
        id: el.getAttribute("data-topic") ?? "",
        visible: el.checkVisibility({ checkVisibilityCSS: true }),
        text: (el.textContent ?? "").trim().slice(0, 80),
      });
    }
    return found;
  });
  expect(anchors.length).toBeGreaterThanOrEqual(50);
  for (const anchor of anchors) {
    expect(anchor.id, "an anchor has no topic id").not.toBe("");
    expect(anchor.visible, `the anchor for ${anchor.id} is hidden`).toBe(true);
    expect(anchor.text, `the anchor for ${anchor.id} names nothing`).not.toBe("");
  }
  // Every link in the roadmap list points at an anchor that exists.
  const links = await page.locator(".zi-topic-chips a.zi-topic-chip").all();
  // O3: same-named roadmap topics taught in one section share a "Label ×N" chip.
  const merged = await page.evaluate(() => Array.from(document.querySelectorAll(".zi-topic-chips a.zi-topic-chip"))
    .reduce((n, a) => { const m = /×(\d+)$/.exec((a.textContent ?? "").trim()); return n + (m ? Number(m[1]) - 1 : 0); }, 0));
  expect(links.length + merged).toBeGreaterThanOrEqual(50);
  for (const link of links) {
    const href = await link.getAttribute("href");
    expect(href).toMatch(/^#topic-/);
    await expect(page.locator(href as string)).toHaveCount(1);
  }
});

test("repeated roadmap labels carry the target's authored section number (O3)", async ({ page }) => {
  await page.goto(CHAPTER);
  const groups = await page.locator(".zi-topic-chips .zi-topic-group").evaluateAll((nodes) =>
    nodes.map((group) => Array.from(group.querySelectorAll("a.zi-topic-chip")).map((a) => ({
      text: (a.textContent ?? "").trim(), href: a.getAttribute("href") ?? "",
    }))));
  let disambiguated = 0;
  for (const chips of groups) {
    // No two chips in one group may read the same (O3).
    const texts = chips.map((c) => c.text);
    expect(new Set(texts).size, `a group repeats a chip label: ${texts.join(", ")}`).toBe(texts.length);
    for (const chip of chips) {
      if (/ ×\d+$/.test(chip.text)) { disambiguated += 1; continue; }
      const m = / · (\d+\.\d+)$/.exec(chip.text);
      if (!m) continue;
      disambiguated += 1;
      const heading = await page.evaluate((href) => {
        const target = document.querySelector(href);
        const section = target && target.closest("section");
        const h = section && section.querySelector("h1, h2, h3, h4, h5, h6");
        return (h?.textContent ?? "").trim();
      }, chip.href);
      expect(heading, `${chip.text}: number did not come from its target heading`).toMatch(new RegExp(`^${m[1]}\\b`));
    }
  }
  expect(disambiguated, "no repeated labels were disambiguated").toBeGreaterThan(0);
});

test("without JavaScript the playgrounds explain themselves and code shows in both languages", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto(FROM_DISK);
    await expect(page.locator("#prompt-builder [data-pb-status]")).toContainText("Enable JavaScript");
    await expect(page.locator("#confusion-matrix [data-cm-status]")).toContainText("Enable JavaScript");
    await expect(page.locator('pre.code[data-lang-only="ts"]').first()).toBeVisible();
    await expect(page.locator('pre.code[data-lang-only="py"]').first()).toBeVisible();
  } finally {
    await context.close();
  }
});
