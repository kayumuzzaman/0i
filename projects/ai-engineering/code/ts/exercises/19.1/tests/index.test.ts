/** Exercise 19.1 tests on the real LangGraph runtime. */

import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExerciseModule from "../solution/index.ts";

const exMod = await load<typeof ExerciseModule>("index");

it("routes standard billing inquiry to billing node without escalation", async () => {
  const graph = exMod.buildInquiryGraph();
  const result = await graph.invoke({
    inquiry: "Can you send the invoice for last month's charges?",
    trace: [],
  });
  expect(result.category).toBe("billing");
  expect(result.priority).toBe("standard");
  expect(result.assignedQueue).toBe("billing-support");
  expect(result.trace).toEqual(["classify", "billing"]);
  expect(result.response).toContain("Billing team has queued inquiry");
});

it("routes urgent technical outage to technical handler then escalates", async () => {
  const graph = exMod.buildInquiryGraph();
  const result = await graph.invoke({
    inquiry: "Emergency production down: Gateway database connection failed!",
    trace: [],
  });
  expect(result.category).toBe("technical");
  expect(result.priority).toBe("urgent");
  expect(result.assignedQueue).toBe("urgent-incident-response");
  expect(result.trace).toEqual(["classify", "technical", "escalate"]);
  expect(result.response).toContain("[ESCALATED-URGENT]");
});

it("routes security inquiry to security operations", async () => {
  const graph = exMod.buildInquiryGraph();
  const result = await graph.invoke({
    inquiry: "Potential API auth token leak detected in public repository.",
    trace: [],
  });
  expect(result.category).toBe("security");
  expect(result.priority).toBe("standard");
  expect(result.assignedQueue).toBe("security-operations");
  expect(result.trace).toEqual(["classify", "security"]);
});

it("recorded classifier fails closed on an unrecorded inquiry", () => {
  expect(() =>
    new exMod.RecordedClassifier().classify("unknown inquiry"),
  ).toThrow(/No recorded classification/);
});

it("MUTATION: changing a recorded fixture changes the graph's route", async () => {
  const classifier = {
    classify: () => ({
      category: "security" as const,
      priority: "urgent" as const,
    }),
  };
  const graph = exMod.buildInquiryGraph(classifier);
  const result = await graph.invoke({
    inquiry: "anything",
    trace: [],
  });
  expect(result.trace).toEqual(["classify", "security", "escalate"]);
});
