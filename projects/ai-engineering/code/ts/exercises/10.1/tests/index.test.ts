import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { buildPrompt, instructionCost, READ_THE_DOCS_FIRST } =
  await load<typeof Solution>("index");

const PARTS = {
  role: "You are the triage assistant for Kestrel, a ticketing system.",
  task: "Read the ticket and return one label: bug, question or feature-request.",
  context:
    "A bug is something that used to work and no longer does. A question asks how to do something.",
};

it("leaves the prompt alone when the option is absent or false", () => {
  const plain = buildPrompt(PARTS);
  expect(plain.text).not.toContain(READ_THE_DOCS_FIRST);
  expect(plain.text).toBe(buildPrompt(PARTS, { readTheDocsFirst: false }).text);
  const task = plain.sections.find((section) => section.name === "TASK");
  expect(task?.text).toBe(PARTS.task);
});

it("adds the instruction to the TASK section when the option is true", () => {
  const built = buildPrompt(PARTS, { readTheDocsFirst: true });
  const task = built.sections.find((section) => section.name === "TASK");
  expect(task?.text.endsWith(READ_THE_DOCS_FIRST)).toBe(true);
  expect(task?.text.startsWith(PARTS.task)).toBe(true);
  expect(built.text).toContain(READ_THE_DOCS_FIRST);
});

it("keeps the shared builder's section order", () => {
  const built = buildPrompt(PARTS, { readTheDocsFirst: true });
  expect(built.sections.map((section) => section.name)).toEqual([
    "ROLE",
    "TASK",
    "CONTEXT",
  ]);
});

it("reports the tokens and the cost the instruction adds", () => {
  const without = buildPrompt(PARTS, { pricePerMillionTokens: 3 });
  const with_ = buildPrompt(PARTS, {
    pricePerMillionTokens: 3,
    readTheDocsFirst: true,
  });
  expect(with_.tokens).toBeGreaterThan(without.tokens);

  const change = instructionCost(PARTS, 3);
  expect(change.tokens).toBe(with_.tokens);
  expect(change.tokensAdded).toBe(with_.tokens - without.tokens);
  expect(change.tokensAdded).toBeGreaterThan(0);
  expect(change.cost).toBeCloseTo(with_.estimatedCost, 12);
  expect(change.costAdded).toBeCloseTo(
    (change.tokensAdded / 1_000_000) * 3,
    12,
  );
  expect(change.costAdded).toBeGreaterThan(0);
});

it("prices the prompt at the price it is given", () => {
  const cheap = buildPrompt(PARTS, { pricePerMillionTokens: 1 });
  const dear = buildPrompt(PARTS, { pricePerMillionTokens: 10 });
  expect(dear.estimatedCost).toBeCloseTo(cheap.estimatedCost * 10, 12);
});
