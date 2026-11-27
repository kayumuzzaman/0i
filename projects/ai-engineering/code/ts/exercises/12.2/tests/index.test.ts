import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const index = await load<typeof Index>("index");

/**
 * Exercise 12.2's tests.
 *
 * The Python twin of this suite lives at
 * `code/py/exercises/12.2/tests/test_index.py`; the two assert the same
 * numbers, so a reader who moves between the language tracks sees one answer,
 * not two.
 */

it("loads the shipped ticket sample", () => {
  const tickets = index.loadTickets();
  expect(tickets.length).toBe(200);
  expect(tickets.filter((ticket) => ticket.split === "train").length).toBe(140);
  expect(tickets.filter((ticket) => ticket.split === "test").length).toBe(30);
});

it("trainCentroids needs training data", () => {
  expect(() => index.trainCentroids([])).toThrow(RangeError);
});

it("classify needs a centroid", () => {
  expect(() => index.classify([1, 0], {})).toThrow(RangeError);
});

it("scores the held-out split", () => {
  // Hand-checked: 28 of the 30 held-out tickets' category is right.
  const tickets = index.loadTickets();
  const report = index.evaluateBaseline(tickets);
  expect(report.size).toBe(30);
  expect(report.accuracy).toBeCloseTo(28 / 30, 9);
  expect(report.categories).toEqual([
    "billing",
    "bug",
    "feature_request",
    "how_to",
    "security",
  ]);
});

it("compares the baseline with Project B", () => {
  const tickets = index.loadTickets();
  const comparison = index.compareWithProjectB(tickets);
  expect(comparison.embeddingClassifierAccuracy).toBeCloseTo(28 / 30, 9);
  expect(comparison.projectBAccuracy).toBeCloseTo(14 / 15, 9);
});
