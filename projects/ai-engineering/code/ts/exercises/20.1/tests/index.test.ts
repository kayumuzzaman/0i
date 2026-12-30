import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 20.1: Worker Agent Router", () => {
  it("routes search and doc queries to researcher", () => {
    expect(exMod.routeTask("Find docs for Vector Index")).toBe("researcher");
    expect(exMod.routeTask("Learn about memory architectures")).toBe(
      "researcher",
    );
  });

  it("routes code and implementation tasks to coder", () => {
    expect(exMod.routeTask("Implement binary search tree")).toBe("coder");
    expect(exMod.routeTask("Fix null pointer bug in gateway")).toBe("coder");
  });

  it("routes verification tasks to reviewer", () => {
    expect(exMod.routeTask("Review pull request #42")).toBe("reviewer");
    expect(exMod.routeTask("Verify compliance with EU AI Act")).toBe(
      "reviewer",
    );
  });

  it("looks for the coder words first", () => {
    expect(exMod.routeTask("Review the code of the gateway")).toBe("coder");
    expect(exMod.routeTask("Check the fix for issue 12")).toBe("coder");
  });
});
