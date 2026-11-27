import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const index = await load<typeof Index>("index");

it("finds the relevant document", () => {
  const results = index.rankForQuery(
    "Which platform service delivers webhooks?",
  );
  expect(results.length).toBe(5);
  expect(results[0]?.id).toBe("KES-DOC-001");
});

it("moves with the query", () => {
  const first = index.rankForQuery("Which platform service delivers webhooks?");
  const second = index.rankForQuery(
    "How do I reset a password in the customer portal?",
  );
  expect(first[0]?.id).not.toBe(second[0]?.id);
});

it("costs 4 bytes per dimension at float32", () => {
  expect(index.storageCost(40, 384)).toBe(40 * 384 * 4);
  expect(index.storageCost(0, 384)).toBe(0);
  expect(index.storageCost(40, 0)).toBe(0);
});

it("costs a quarter as much when quantised", () => {
  const full = index.storageCost(40, 384, false);
  const quantised = index.storageCost(40, 384, true);
  expect(quantised).toBe(full / 4);
  expect(quantised).toBe(40 * 384 * 1);
});

it("rejects negative inputs", () => {
  expect(() => index.storageCost(-1, 384)).toThrow(RangeError);
  expect(() => index.storageCost(40, -1)).toThrow(RangeError);
});
