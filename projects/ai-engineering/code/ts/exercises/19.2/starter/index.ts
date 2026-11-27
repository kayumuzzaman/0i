/**
 * Exercise 19.2 Starter: approval interrupt + checkpoint resume + time travel.
 *
 * TODO:
 * 1. `approvalGateNode` — call `interrupt()` for high-risk refunds and map the
 *    resumed decision to approved/rejected.
 * 2. `resumeWorkflow` — deliver the decision with `Command(resume=...)`.
 * 3. `forkAndEditWorkflow` — `updateState` on a real checkpoint and replay.
 */

import {
  Annotation,
  type CompiledAgentGraph,
  createGraph,
  END,
  forkFrom,
  interrupt,
  MemoryCheckpointer,
  resumeGraph,
  threadConfig,
} from "../../../shared/graph/index.ts";

export type RefundStatus =
  | "evaluating"
  | "interrupted"
  | "approved"
  | "rejected"
  | "completed";

export interface RefundState {
  orderId: string;
  amount: number;
  reason: string;
  riskScore: number;
  status: RefundStatus;
  refundReceiptId?: string;
  approverNotes?: string;
  trace: string[];
  lastNode: string;
}

const refundState = Annotation.Root({
  orderId: Annotation<string>({ reducer: (_l, r) => r, default: () => "" }),
  amount: Annotation<number>({ reducer: (_l, r) => r, default: () => 0 }),
  reason: Annotation<string>({ reducer: (_l, r) => r, default: () => "" }),
  riskScore: Annotation<number>({ reducer: (_l, r) => r, default: () => 0 }),
  status: Annotation<RefundStatus>({
    reducer: (_l, r) => r ?? "evaluating",
    default: () => "evaluating",
  }),
  refundReceiptId: Annotation<string | undefined>({
    reducer: (l, r) => r ?? l,
  }),
  approverNotes: Annotation<string | undefined>({ reducer: (l, r) => r ?? l }),
  trace: Annotation<string[]>({
    reducer: (l, r) => [...(l ?? []), ...(r ?? [])],
    default: () => [],
  }),
  lastNode: Annotation<string>({
    reducer: (_l, r) => r ?? "",
    default: () => "",
  }),
});

export class MemorySaver extends MemoryCheckpointer {}

export function evaluateRiskNode(state: RefundState): Partial<RefundState> {
  return {
    riskScore: state.amount > 50 ? 0.85 : 0.2,
    trace: ["evaluateRisk"],
    lastNode: "evaluateRisk",
  };
}

export function approvalGateNode(state: RefundState): Partial<RefundState> {
  void interrupt;
  void state;
  throw new Error("TODO: implement approvalGateNode in the starter");
}

export function executeRefundNode(state: RefundState): Partial<RefundState> {
  return {
    status: "completed",
    refundReceiptId: `REF-${state.orderId}-${Math.round(state.amount)}`,
    trace: ["executeRefund"],
    lastNode: "executeRefund",
  };
}

export function rejectRefundNode(_state: RefundState): Partial<RefundState> {
  return {
    status: "rejected",
    trace: ["rejectRefund"],
    lastNode: "rejectRefund",
  };
}

export function shouldExecuteOrReject(state: RefundState): string {
  if (state.status === "interrupted") return END;
  if (state.status === "approved") return "executeRefund";
  return "rejectRefund";
}

export function buildRefundGraph(
  checkpointer: MemorySaver,
): CompiledAgentGraph {
  return createGraph({
    schema: refundState,
    nodes: {
      evaluateRisk: evaluateRiskNode,
      approvalGate: approvalGateNode,
      executeRefund: executeRefundNode,
      rejectRefund: rejectRefundNode,
    },
    edges: [
      ["evaluateRisk", "approvalGate"],
      ["executeRefund", END],
      ["rejectRefund", END],
    ],
    conditionalEdges: { approvalGate: shouldExecuteOrReject },
    checkpointer,
  });
}

export async function resumeWorkflow(
  graph: CompiledAgentGraph,
  threadId: string,
  decision: { approved: boolean; approverNotes?: string },
): Promise<RefundState> {
  void graph;
  void threadId;
  void decision;
  void resumeGraph;
  throw new Error("TODO: implement resumeWorkflow in the starter");
}

export async function forkAndEditWorkflow(
  graph: CompiledAgentGraph,
  threadId: string,
  mutations: Partial<RefundState>,
): Promise<RefundState> {
  void graph;
  void threadId;
  void mutations;
  void forkFrom;
  void threadConfig;
  throw new Error("TODO: implement forkAndEditWorkflow in the starter");
}
