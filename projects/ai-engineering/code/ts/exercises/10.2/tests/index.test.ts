import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { VersionedRegistry, promptHash } = await load<typeof Solution>("index");

const V1 = { task: "Classify the ticket." };
const V2 = { task: "Classify the ticket and explain why." };

it("registers the first version as version 1", () => {
  const registry = new VersionedRegistry();
  const first = registry.register("triage", V1);
  expect(first.id).toBe("triage");
  expect(first.version).toBe(1);
  expect(first.hash).toBe(promptHash(V1));
});

it("returns the same version when the same content is registered again", () => {
  const registry = new VersionedRegistry();
  const first = registry.register("triage", V1);
  const again = registry.register("triage", V1);
  expect(again).toBe(first);
  expect(again.version).toBe(1);
  expect(registry.list("triage")).toHaveLength(1);
});

it("adds the next version when the content differs, keeping the old one", () => {
  const registry = new VersionedRegistry();
  registry.register("triage", V1);
  const second = registry.register("triage", V2);
  expect(second.version).toBe(2);
  expect(second.hash).not.toBe(promptHash(V1));
  expect(registry.list("triage")).toHaveLength(2);
  expect(registry.get("triage", 1)?.hash).toBe(promptHash(V1));
});

it("refuses to overwrite a version with different content", () => {
  const registry = new VersionedRegistry();
  registry.register("triage", V1);
  registry.register("triage", V2);
  expect(() =>
    registry.registerVersion("triage", 1, { task: "Something else." }),
  ).toThrow("version 1 of triage already holds different content");
  expect(() =>
    registry.registerVersion("triage", 2, { task: "Something else." }),
  ).toThrow("version 2 of triage already holds different content");
  // The error is a plain Error.
  expect(() =>
    registry.registerVersion("triage", 1, { task: "Something else." }),
  ).toThrow(Error);
  // Nothing was written.
  expect(registry.list("triage")).toHaveLength(2);
});

it("refuses a version number that does not exist yet", () => {
  const registry = new VersionedRegistry();
  registry.register("triage", V1);
  expect(() => registry.registerVersion("triage", 3, V2)).toThrow(
    "version 3 of triage does not exist yet",
  );
});

it("counts a return to older content as a new version", () => {
  const registry = new VersionedRegistry();
  registry.register("triage", V1);
  registry.register("triage", V2);
  expect(registry.register("triage", V1).version).toBe(3);
  expect(registry.list("triage")).toHaveLength(3);
});

it("lets you pin the next free number", () => {
  const registry = new VersionedRegistry();
  registry.register("triage", V1);
  expect(registry.registerVersion("triage", 2, V2).version).toBe(2);
  expect(registry.get("triage", 2)?.hash).toBe(promptHash(V2));
});

it("allows the same content under the same version number", () => {
  const registry = new VersionedRegistry();
  const first = registry.register("triage", V1);
  const again = registry.registerVersion("triage", 1, V1);
  expect(again.version).toBe(1);
  expect(again.hash).toBe(first.hash);
  expect(registry.list("triage")).toHaveLength(1);
});

it("reports which versions are live, newest first", () => {
  const registry = new VersionedRegistry();
  registry.register("triage", V1);
  registry.register("triage", V2);
  registry.register("summary", V1);
  expect(registry.live()).toEqual([
    { id: "summary", version: 1 },
    { id: "triage", version: 2 },
    { id: "triage", version: 1 },
  ]);
});
