import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { add } = await load<typeof Solution>("index");

it("adds two numbers", () => {
  expect(add(2, 3)).toBe(5);
});
