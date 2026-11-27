/** Exercise 19.2 tests on the real LangGraph runtime. */

import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { graphHistory, threadConfig } from "../../../shared/graph/index.ts";
import type * as ExerciseModule from "../solution/index.ts";

const exMod = await load<typeof ExerciseModule>("index");

function refund(
  orderId: string,
  amount: number,
  reason: string,
): ExerciseModule.RefundState {
  return {
    orderId,
    amount,
    reason,
    riskScore: 0,
    status: "evaluating",
    trace: [],
    lastNode: "",
  };
}

it("auto-approves low-risk refund under $50 without interrupt", async () => {
  const graph = exMod.buildRefundGraph(new exMod.MemorySaver());
  const result = (await graph.invoke(
    refund("ORD-101", 25, "Item slightly delayed"),
    threadConfig("order-101"),
  )) as ExerciseModule.RefundState;
  expect(result.status).toBe("completed");
  expect(result.riskScore).toBe(0.2);
  expect(result.refundReceiptId).toBe("REF-ORD-101-25");
  expect(result.trace).toEqual([
    "evaluateRisk",
    "approvalGate",
    "executeRefund",
  ]);
});

it("interrupts high-risk refund and persists the checkpoint", async () => {
  const checkpointer = new exMod.MemorySaver();
  const graph = exMod.buildRefundGraph(checkpointer);
  await graph.invoke(
    refund("ORD-202", 90, "Customer unhappy"),
    threadConfig("order-202"),
  );
  const snap = await graph.getState(threadConfig("order-202"));
  const interruptValue = snap.tasks[0]?.interrupts?.[0]?.value as
    | { type?: string }
    | undefined;
  expect(interruptValue?.type).toBe("refund-approval");
  expect(snap.next).toContain("approvalGate");
  const history = await graphHistory(graph, "order-202");
  expect(history.length).toBeGreaterThanOrEqual(3);
});

it("resumes interrupted refund on supervisor approval", async () => {
  const graph = exMod.buildRefundGraph(new exMod.MemorySaver());
  await graph.invoke(
    refund("ORD-303", 80, "Defective item"),
    threadConfig("order-303"),
  );
  const resumed = await exMod.resumeWorkflow(graph, "order-303", {
    approved: true,
    approverNotes: "Verified receipt and return shipment tracking.",
  });
  expect(resumed.status).toBe("completed");
  expect(resumed.refundReceiptId).toBe("REF-ORD-303-80");
  expect(resumed.approverNotes).toContain("Verified receipt");
});

it("resumes interrupted refund on supervisor rejection", async () => {
  const graph = exMod.buildRefundGraph(new exMod.MemorySaver());
  await graph.invoke(
    refund("ORD-404", 150, "Buyer remorse"),
    threadConfig("order-404"),
  );
  const resumed = await exMod.resumeWorkflow(graph, "order-404", {
    approved: false,
    approverNotes: "Past 90-day warranty window.",
  });
  expect(resumed.status).toBe("rejected");
  expect(resumed.refundReceiptId).toBeUndefined();
});

it("supports real time-travel state editing at a checkpoint", async () => {
  const graph = exMod.buildRefundGraph(new exMod.MemorySaver());
  await graph.invoke(
    refund("ORD-505", 100, "Restocking fee dispute"),
    threadConfig("order-505"),
  );
  const forked = await exMod.forkAndEditWorkflow(graph, "order-505", {
    amount: 40,
    approverNotes: "Adjusted to 40 dollar goodwill credit.",
  });
  expect(forked.status).toBe("completed");
  expect(forked.amount).toBe(40);
  expect(forked.riskScore).toBe(0.2);
  expect(forked.refundReceiptId).toBe("REF-ORD-505-40");
});

it("MUTATION: a rejection cannot produce a receipt", async () => {
  const graph = exMod.buildRefundGraph(new exMod.MemorySaver());
  await graph.invoke(
    refund("ORD-606", 120, "Dispute"),
    threadConfig("order-606"),
  );
  const resumed = await exMod.resumeWorkflow(graph, "order-606", {
    approved: false,
  });
  expect(resumed.refundReceiptId).toBeUndefined();
  expect(resumed.status).toBe("rejected");
});
