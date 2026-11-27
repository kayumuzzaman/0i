import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const target = await load<typeof Index>("index");

/**
 * Exercise 14.2's tests. The Python twin is in `code/py/exercises/14.2/tests/`.
 *
 * The numbers below come from running the solution's algorithm by hand over
 * the shipped fixture: for each model, rank the 40 documents by cosine
 * similarity to each of the twelve test questions, keep the top 5, and
 * score with the shared recall@5, MRR and nDCG.
 */

it("returns one row per model, in fixture order", async () => {
  const rows = target.compareModels();
  expect(rows.map((row) => row.id)).toEqual([
    "kestrel-mini",
    "kestrel-base",
    "kestrel-large",
  ]);
  for (const row of rows) {
    expect(Object.keys(row).sort()).toEqual(
      [
        "dims",
        "id",
        "label",
        "latencyMs",
        "metrics",
        "pricePerMillionTokens",
      ].sort(),
    );
  }
});

it("the three models score the hand-computed numbers", async () => {
  const rows = target.compareModels();
  const byId = new Map(rows.map((row) => [row.id, row]));

  const mini = byId.get("kestrel-mini")?.metrics;
  expect(mini?.recallAtK).toBeCloseTo(0.5, 9);
  expect(mini?.meanReciprocalRank).toBeCloseTo(0.3680555555555555, 9);
  expect(mini?.ndcg).toBeCloseTo(0.3692230465061161, 9);

  const base = byId.get("kestrel-base")?.metrics;
  expect(base?.recallAtK).toBeCloseTo(0.3333333333333333, 9);
  expect(base?.meanReciprocalRank).toBeCloseTo(0.2527777777777778, 9);
  expect(base?.ndcg).toBeCloseTo(0.256689934237651, 9);

  const large = byId.get("kestrel-large")?.metrics;
  expect(large?.recallAtK).toBeCloseTo(0.5, 9);
  expect(large?.meanReciprocalRank).toBeCloseTo(0.4236111111111111, 9);
  expect(large?.ndcg).toBeCloseTo(0.41511059173275316, 9);
});

it("winners break ties in favour of the earlier model", async () => {
  const rows = target.compareModels();
  const result = target.winners(rows);
  // kestrel-mini and kestrel-large tie on recall@5 at 0.5; kestrel-mini
  // comes first, so it wins the tie.
  expect(result.recallAtK).toBe("kestrel-mini");
  // kestrel-large's nDCG (0.4151) is the highest, outright.
  expect(result.ndcg).toBe("kestrel-large");
  // kestrel-mini is cheapest and fastest by construction.
  expect(result.cost).toBe("kestrel-mini");
  expect(result.latency).toBe("kestrel-mini");
});

it("a smaller k changes the ranking width", async () => {
  const wide = target.compareModels(5);
  const narrow = target.compareModels(1);
  expect(wide).toHaveLength(3);
  expect(narrow).toHaveLength(3);
  for (let index = 0; index < wide.length; index += 1) {
    expect(narrow[index]?.metrics.recallAtK).toBeLessThanOrEqual(
      wide[index]?.metrics.recallAtK ?? 1,
    );
  }
});
