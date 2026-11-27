/**
 * Exercise 19.2: approval interrupts and checkpoint resumption on a REAL
 * LangGraph graph. The gate calls `interrupt()` and resumes with `Command`;
 * time travel uses `updateState` on a real checkpoint.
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

/** Deterministic risk policy: no model call is involved. */
export function evaluateRiskNode(state: RefundState): Partial<RefundState> {
  return {
    riskScore: state.amount > 50 ? 0.85 : 0.2,
    trace: ["evaluateRisk"],
    lastNode: "evaluateRisk",
  };
}

export function approvalGateNode(state: RefundState): Partial<RefundState> {
  if (state.status === "approved" || state.status === "rejected") {
    return { trace: ["approvalGate"], lastNode: "approvalGate" };
  }
  if (state.riskScore < 0.5) {
    return {
      status: "approved",
      trace: ["approvalGate"],
      lastNode: "approvalGate",
    };
  }
  // Real interrupt: the runtime persists this node and re-runs it on resume.
  const decision = interrupt({
    type: "refund-approval",
    orderId: state.orderId,
    amount: state.amount,
  }) as { approved: boolean; approverNotes?: string } | boolean;
  const approved =
    typeof decision === "boolean" ? decision : decision?.approved === true;
  return {
    status: approved ? "approved" : "rejected",
    approverNotes:
      typeof decision === "object" ? decision.approverNotes : undefined,
    trace: ["approvalGate"],
    lastNode: "approvalGate",
  };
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
  return (await resumeGraph(
    graph,
    threadId,
    decision,
  )) as unknown as RefundState;
}

/** Time travel: edit state at a real checkpoint, then replay the branch. */
export async function forkAndEditWorkflow(
  graph: CompiledAgentGraph,
  threadId: string,
  mutations: Partial<RefundState>,
): Promise<RefundState> {
  const amount = mutations.amount ?? 0;
  await forkFrom(graph, threadId, "evaluateRisk", {
    ...mutations,
    amount,
    riskScore: amount > 50 ? 0.85 : 0.2,
    status: "evaluating",
    lastNode: "evaluateRisk",
  } as Partial<RefundState>);
  return (await graph.invoke(null, threadConfig(threadId))) as RefundState;
}
