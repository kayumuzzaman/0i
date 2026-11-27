import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { agreementRate, compare, selfConsistency } =
  await load<typeof Solution>("index");

it("takes the majority answer and counts its votes", () => {
  const result = selfConsistency(["bug", "bug", "question"]);
  expect(result.answer).toBe("bug");
  expect(result.votes).toBe(2);
  expect(result.samples).toBe(3);
});

it("returns the empty answer for no samples", () => {
  const result = selfConsistency([]);
  expect(result.answer).toBe("");
  expect(result.votes).toBe(0);
  expect(result.samples).toBe(0);
  expect(agreementRate([])).toBe(0);
});

it("breaks a tie in favour of the answer that came first", () => {
  const result = selfConsistency(["question", "bug"]);
  expect(result.answer).toBe("question");
  expect(result.votes).toBe(1);
  const other = selfConsistency(["bug", "question"]);
  expect(other.answer).toBe("bug");
});

it("reports the agreement rate as the share of the majority answer", () => {
  expect(agreementRate(["bug", "bug", "question"])).toBeCloseTo(2 / 3, 12);
  expect(agreementRate(["bug", "bug", "bug"])).toBe(1);
  expect(agreementRate(["bug", "question"])).toBeCloseTo(0.5, 12);
});

it("compares the majority answer with the accuracy of one sample", () => {
  // The first sample is wrong, but the majority is right.
  const result = compare(["question", "bug", "bug"], "bug");
  expect(result.answer).toBe("bug");
  expect(result.agreement).toBeCloseTo(2 / 3, 12);
  expect(result.singleAccuracy).toBe(0);
  expect(result.majorityAccuracy).toBe(1);

  // The first sample is right, and the majority is too.
  const agreed = compare(["bug", "bug", "question"], "bug");
  expect(agreed.singleAccuracy).toBe(1);
  expect(agreed.majorityAccuracy).toBe(1);

  // The majority is wrong, and so is the first sample.
  const wrong = compare(["question", "question", "bug"], "bug");
  expect(wrong.singleAccuracy).toBe(0);
  expect(wrong.majorityAccuracy).toBe(0);
});
