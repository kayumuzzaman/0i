/**
 * Exercise 19.1: conditional routing edges on a REAL LangGraph graph.
 *
 * Classification is a recorded fixture injected at a typed classifier seam.
 * No keyword rule decides the category: an unknown inquiry fails closed.
 */

import { Annotation, createGraph, END } from "../../../shared/graph/index.ts";

export type Category = "billing" | "technical" | "security";
export type Priority = "standard" | "urgent";

export interface InquiryState {
  inquiry: string;
  category?: Category;
  priority?: Priority;
  assignedQueue?: string;
  response?: string;
  trace: string[];
}

export interface Classification {
  category: Category;
  priority: Priority;
}

/** A recorded provider seam: responses are keyed by the exact request. */
export const RECORDED_CLASSIFICATIONS: Readonly<
  Record<string, Classification>
> = {
  "Can you send the invoice for last month's charges?": {
    category: "billing",
    priority: "standard",
  },
  "Emergency production down: Gateway database connection failed!": {
    category: "technical",
    priority: "urgent",
  },
  "Potential API auth token leak detected in public repository.": {
    category: "security",
    priority: "standard",
  },
};

export class RecordedClassifier {
  classify(inquiry: string): Classification {
    const recorded = RECORDED_CLASSIFICATIONS[inquiry];
    if (!recorded)
      throw new Error(`No recorded classification for inquiry: ${inquiry}`);
    return { ...recorded };
  }
}

const inquiryState = Annotation.Root({
  inquiry: Annotation<string>({
    reducer: (_left, right) => right,
    default: () => "",
  }),
  category: Annotation<Category | undefined>({
    reducer: (left, right) => right ?? left,
  }),
  priority: Annotation<Priority | undefined>({
    reducer: (left, right) => right ?? left,
  }),
  assignedQueue: Annotation<string | undefined>({
    reducer: (left, right) => right ?? left,
  }),
  response: Annotation<string | undefined>({
    reducer: (left, right) => right ?? left,
  }),
  trace: Annotation<string[]>({
    reducer: (left, right) => [...(left ?? []), ...(right ?? [])],
    default: () => [],
  }),
});

/** Recorded classification replaces keyword matching. */
export function classifyNode(
  state: InquiryState,
  classifier: RecordedClassifier,
): Partial<InquiryState> {
  const { category, priority } = classifier.classify(state.inquiry);
  return { category, priority, trace: ["classify"] };
}

export function billingHandler(state: InquiryState): Partial<InquiryState> {
  return {
    assignedQueue: "billing-support",
    response: `Billing team has queued inquiry: "${state.inquiry}"`,
    trace: ["billing"],
  };
}

export function technicalHandler(state: InquiryState): Partial<InquiryState> {
  return {
    assignedQueue: "technical-support",
    response: `Technical team has queued diagnostic run for: "${state.inquiry}"`,
    trace: ["technical"],
  };
}

export function securityHandler(state: InquiryState): Partial<InquiryState> {
  return {
    assignedQueue: "security-operations",
    response: `Security team alerted for immediate triage: "${state.inquiry}"`,
    trace: ["security"],
  };
}

export function escalationHandler(state: InquiryState): Partial<InquiryState> {
  return {
    assignedQueue: "urgent-incident-response",
    response: `[ESCALATED-URGENT] ${state.response ?? state.inquiry}`,
    trace: ["escalate"],
  };
}

export function routeByCategory(state: InquiryState): Category {
  return state.category ?? "technical";
}

export function routeByPriority(state: InquiryState): "escalate" | typeof END {
  return state.priority === "urgent" ? "escalate" : END;
}

export function buildInquiryGraph(classifier = new RecordedClassifier()) {
  return createGraph({
    schema: inquiryState,
    nodes: {
      classify: (state: InquiryState) => classifyNode(state, classifier),
      billing: billingHandler,
      technical: technicalHandler,
      security: securityHandler,
      escalate: escalationHandler,
    },
    edges: [["escalate", END]],
    conditionalEdges: {
      classify: routeByCategory,
      billing: routeByPriority,
      technical: routeByPriority,
      security: routeByPriority,
    },
    entry: "classify",
  });
}
