import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { greet } = await load<typeof Solution>("index");

it("greets by name", () => {
  expect(greet("Ada")).toBe("Hello, Ada!");
});
