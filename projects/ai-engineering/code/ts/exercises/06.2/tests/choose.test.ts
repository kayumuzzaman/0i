import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { chooseModels } = await load<typeof Solution>("index");

const licences = {
  "apache-2.0": { commercial: true },
  "api-only": { commercial: null },
  "research-only": { commercial: false },
};
const m = (
  id: string,
  licence: string,
  priceOut: number | null,
  contextWindow: number | null,
) => ({ id, licence, priceOut, contextWindow });
const models = [
  m("a", "apache-2.0", 1, 128_000),
  m("b", "api-only", 0.5, 1_000_000),
  m("c", "research-only", 0.2, 64_000),
  m("d", "not-in-table", 0.3, 200_000),
  m("e", "apache-2.0", null, 262_144),
  m("f", "apache-2.0", 4, null),
];
const ids = (list: { id: string }[]) => list.map((x) => x.id);

it("without the option, keeps every model that passes the limits, in order", () => {
  expect(ids(chooseModels(models, licences, {}))).toEqual([
    "a",
    "b",
    "c",
    "d",
    "e",
    "f",
  ]);
  expect(ids(chooseModels(models, licences, { maxPriceOut: 1 }))).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
  expect(ids(chooseModels(models, licences, { minContext: 200_000 }))).toEqual([
    "b",
    "d",
    "e",
  ]);
});
it("commercialOnly keeps only licences confirmed to allow commercial use", () => {
  expect(ids(chooseModels(models, licences, { commercialOnly: true }))).toEqual(
    ["a", "e", "f"],
  );
});
it("commercialOnly false is the same as leaving it out", () => {
  expect(
    ids(chooseModels(models, licences, { commercialOnly: false })),
  ).toEqual(ids(chooseModels(models, licences, {})));
});
it("treats unknown (null) and unlisted licences as not permitted, never as permitted", () => {
  const out = ids(chooseModels(models, licences, { commercialOnly: true }));
  expect(out).not.toContain("b"); // commercial: null
  expect(out).not.toContain("c"); // commercial: false
  expect(out).not.toContain("d"); // licence key missing from the table
});
it("combines the licence filter with the price and context limits", () => {
  expect(
    ids(
      chooseModels(models, licences, {
        commercialOnly: true,
        maxPriceOut: 2,
        minContext: 100_000,
      }),
    ),
  ).toEqual(["a"]);
});
it("does not modify its input", () => {
  const copy = structuredClone(models);
  chooseModels(models, licences, { commercialOnly: true });
  expect(models).toEqual(copy);
});
