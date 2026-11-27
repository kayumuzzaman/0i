import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { budgetForPercent, dropSummary } = await load<typeof Solution>("index");

/**
 * The token counts behind the exercise are hand-checkable:
 * `estimateTokens(text)` is `ceil(utf8 bytes / 4)`.
 *
 *   the system section                              122 bytes -> 31 tokens
 *   "The user's name is Sam."                        23 bytes ->  6 tokens
 *   "Sam asked about the deployment last week."      41 bytes -> 11 tokens
 *   "Release notes: the cache fix ships on Friday."  45 bytes -> 12 tokens
 */
const PROFILE = "The user's name is Sam.";
const HISTORY = "Sam asked about the deployment last week.";
const DOCUMENT = "Release notes: the cache fix ships on Friday.";

const _SOURCES = [
  { id: "history", origin: "history", text: HISTORY, priority: 5 },
  { id: "doc", origin: "retrieval", text: DOCUMENT, priority: 1 },
  { id: "profile", origin: "profile", text: PROFILE, priority: 10 },
];

describe("sizing a budget from a percentage of the window", () => {
  it("multiplies the window by the percentage", () => {
    expect(budgetForPercent(200, 50)).toBe(100);
    expect(budgetForPercent(8000, 25)).toBe(2000);
    expect(budgetForPercent(200, 100)).toBe(200);
    expect(budgetForPercent(200, 0)).toBe(0);
  });

  it("rounds down, so the context never goes over the percentage", () => {
    // 200 * 29% is 58 exactly; 101 * 29% is 29.29, which rounds down to 29.
    expect(budgetForPercent(200, 29)).toBe(58);
    expect(budgetForPercent(101, 29)).toBe(29);
    expect(budgetForPercent(999, 1)).toBe(9);
  });

  it("rejects a percentage outside 0 to 100", () => {
    for (const percent of [-1, 101, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => budgetForPercent(200, percent)).toThrow(RangeError);
    }
  });

  it("rejects a negative window", () => {
    for (const window of [-1, Number.NaN]) {
      expect(() => budgetForPercent(window, 50)).toThrow(RangeError);
    }
  });

  it("gives the packer a budget it can respect", () => {
    // The three sources cost 31 (system) + 6 + 11 + 12 = 60 tokens.
    // At a budget of 50 the document does not fit, so the packer drops it.
    const budget = budgetForPercent(200, 25);
    expect(budget).toBe(50);
    expect(31 + 6 + 11).toBeLessThanOrEqual(budget);
    expect(31 + 6 + 11 + 12).toBeGreaterThan(budget);
  });
});

describe("the drop summary", () => {
  it("names the reason of every dropped source, in order", () => {
    expect(
      dropSummary([
        { id: "doc", reason: "budget" },
        { id: "history", reason: "reserve" },
      ]),
    ).toEqual(["doc: budget", "history: reserve"]);
  });

  it("is empty when nothing was dropped", () => {
    expect(dropSummary([])).toEqual([]);
  });

  it("keeps an empty id as an empty id", () => {
    expect(dropSummary([{ id: "", reason: "budget" }])).toEqual([": budget"]);
  });
});
