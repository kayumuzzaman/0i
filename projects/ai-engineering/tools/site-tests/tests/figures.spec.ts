import { expect, test } from "./fixtures";

// The figures are the part of the book a reader is most likely to read without running anything,
// so a wrong figure is where a silent error is most expensive. These tests read the numbers the
// figures print and check them against the computation the playground actually performs.
//
// The generic guard -- "no figure claims more tokens than the budget it prints" -- catches the
// class rather than one instance: a figure that says it used more tokens than its own budget is
// arithmetically impossible whatever it is about.
//
// The specific guard pins FIG 11.1 to the context packer: the figure's own label, its ledger
// line and the playground's computed total must all be the same number.

const CHAPTER_10 = "chapters/10-prompt-engineering.html";
const CHAPTER_11 = "chapters/11-context-engineering-and-memory.html";

// "68 of 80 tokens used", "62 of 80" -- a used-count and a budget, in that order.
const USED_OF_BUDGET = /(\d+)\s+of\s+(\d+)/g;

/** Every text run in every figure on the page, with the figure it came from. */
async function figureTexts(page: import("@playwright/test").Page) {
  return page.locator("main figure").evaluateAll((figures) =>
    figures.flatMap((figure, index) =>
      [...figure.querySelectorAll("svg text, svg desc")].map((node) => ({
        figure: index + 1,
        text: (node.textContent ?? "").trim(),
      })),
    ),
  );
}

test.describe("no figure claims more tokens than the budget it prints", () => {
  for (const chapter of [CHAPTER_10, CHAPTER_11]) {
    test(`${chapter}: every "N of M" in a figure has N <= M`, async ({ page }) => {
      await page.goto(chapter);
      const runs = await figureTexts(page);
      expect(runs.length, "the chapter has no figure text to check").toBeGreaterThan(0);
      const checked: string[] = [];
      for (const run of runs) {
        // Reset the sticky regex so each string starts from the beginning.
        USED_OF_BUDGET.lastIndex = 0;
        for (let match = USED_OF_BUDGET.exec(run.text); match; match = USED_OF_BUDGET.exec(run.text)) {
          const used = Number(match[1]);
          const budget = Number(match[2]);
          checked.push(`figure ${run.figure}: ${run.text}`);
          expect(
            used,
            `figure ${run.figure} says it used ${used} of ${budget} tokens: ${run.text}`,
          ).toBeLessThanOrEqual(budget);
        }
      }
      // The guard must actually have found something to check, or it is vacuous.
      expect(checked.length, "no figure printed an 'N of M' number").toBeGreaterThan(0);
    });
  }
});

test("FIG 11.1 prints the same token total the context packer computes", async ({ page }) => {
  await page.goto(CHAPTER_11);

  // What the playground computes at its defaults: budget 80, reserve 12.
  const summary = (await page.locator("[data-packer-summary]").textContent()) ?? "";
  const computed = summary.match(/(\d+) tokens used of (\d+)/);
  expect(computed, `the packer summary does not report a token total: ${summary}`).not.toBeNull();
  const used = Number(computed![1]);
  const budget = Number(computed![2]);
  expect(used).toBeLessThanOrEqual(budget);

  // The figure's own label: "62 of 80 tokens used".
  const figure = page.locator("main figure").nth(0);
  const texts = await figure.locator("svg text").evaluateAll((nodes) =>
    nodes.map((node) => (node.textContent ?? "").trim()),
  );
  const label = texts.find((text) => /tokens used$/.test(text));
  expect(label, "FIG 11.1 has no '... tokens used' label").toBeDefined();
  const printed = label!.match(/(\d+)\s+of\s+(\d+)/);
  expect(printed, `FIG 11.1's label does not print a total: ${label}`).not.toBeNull();
  expect(
    Number(printed![1]),
    `FIG 11.1 says ${printed![1]} tokens used, the packer computes ${used}: ${label}`,
  ).toBe(used);
  expect(Number(printed![2]), `FIG 11.1 prints a different budget than the packer: ${label}`).toBe(budget);

  // The figure's ledger line: "31 system + 8 question + 6 profile + 17 tool = 62 of 80".
  // Its parts must add up to the total it claims, and to the total the packer computes.
  const ledger = texts.find((text) => /=\s*\d+\s+of\s+\d+$/.test(text));
  expect(ledger, "FIG 11.1 has no ledger line").toBeDefined();
  const sides = ledger!.split("=");
  const terms = sides[0]!.trim().split("+").map((term) => Number(term.trim().split(/\s+/)[0]));
  expect(terms.every((term) => Number.isFinite(term)), `the ledger has a term that is not a number: ${ledger}`).toBe(true);
  const sum = terms.reduce((total, term) => total + term, 0);
  expect(sum, `the ledger's terms do not add up to the total: ${ledger}`).toBe(used);

  const ledgerTotal = ledger!.match(/=\s*(\d+)\s+of\s+(\d+)/);
  expect(Number(ledgerTotal![1]), `the ledger's total is not the packer's total: ${ledger}`).toBe(used);
  expect(Number(ledgerTotal![2]), `the ledger's budget is not the packer's budget: ${ledger}`).toBe(budget);
});

test("FIG 11.1's description and caption agree with its own label", async ({ page }) => {
  await page.goto(CHAPTER_11);
  const figure = page.locator("main figure").nth(0);
  const desc = (await figure.locator("svg desc").textContent()) ?? "";
  const caption = (await figure.locator("figcaption").textContent()) ?? "";
  const texts = await figure.locator("svg text").evaluateAll((nodes) =>
    nodes.map((node) => (node.textContent ?? "").trim()),
  );
  const label = texts.find((text) => /tokens used$/.test(text))!;
  const printed = label.match(/(\d+)\s+of\s+(\d+)/)!;
  const used = Number(printed[1]);
  const budget = Number(printed[2]);

  // The description says the arithmetic in words: "equals 62 tokens used of 80".
  expect(desc, "the description does not state a token total").toMatch(
    new RegExp(`${used} tokens used of ${budget}`),
  );
  // And the caption names the budget the figure is drawn at.
  expect(caption, "the caption does not name the budget").toContain(`${budget}-token window`);
});
