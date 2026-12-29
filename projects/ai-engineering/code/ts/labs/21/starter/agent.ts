/**
 * Lab 21: Ambient Overnight Triage Agent (TypeScript starter).
 *
 * YOUR TASK: build a real LangGraph StateGraph with a checkpointer. The publish
 * node must write to a downstream ledger, interrupt inside the node, and rely
 * on a local idempotency guard plus downstream dedupe for exactly one draft.
 */

import type { MemorySaver } from "@langchain/langgraph";
import type {
  AgentMessage,
  ResponsesItem,
} from "../../../shared/agents/index.ts";

export interface IssueItem {
  id: string;
  title: string;
  description: string;
  severity: "low" | "medium" | "high" | "critical";
}

export interface TriageDraft {
  issueId: string;
  idempotencyKey: string;
  proposedAction: string;
  status: "pending_approval" | "approved" | "rejected";
  timestamp: string;
}

export interface AgentCheckpoint {
  lastProcessedId?: string;
  completedIssueIds: string[];
  inbox: TriageDraft[];
}

export interface DownstreamLedger {
  publish(key: string, draft: TriageDraft): { created: boolean };
  size(): number;
  keys(): string[];
}

export interface TriageResponsesSeam {
  responses: {
    create(params: {
      model: string;
      input: AgentMessage[];
    }): Promise<{ output: ResponsesItem[] }>;
  };
}

export interface TriageOptions {
  provider?: TriageResponsesSeam;
  downstream?: DownstreamLedger;
  checkpointer?: MemorySaver;
  threadId?: string;
}

export interface TriageEvidence {
  inbox: TriageDraft[];
  completedIssueIds: string[];
  downstreamSize: number;
  downstreamKeys: string[];
  replays: number;
  resumes: number;
}

export function createDownstreamLedger(): DownstreamLedger {
  throw new Error("TODO: createDownstreamLedger - dedupe by idempotency key");
}

export function textFromResponsesItems(
  _items: readonly ResponsesItem[],
): string {
  throw new Error("TODO: textFromResponsesItems - read the recorded decision");
}

/** The recorded model replies, given: the tests read them from this file, so leave them as they are. */
export const defaultTriageRecordings: Readonly<
  Record<string, readonly ResponsesItem[]>
> = {
  "ISSUE-101": [
    {
      type: "message",
      role: "assistant",
      content:
        "Recorded decision: open a P1 incident channel for connection-pool exhaustion.",
    },
  ],
  "ISSUE-102": [
    {
      type: "message",
      role: "assistant",
      content:
        "Recorded decision: file the footer-link typo in the docs backlog.",
    },
  ],
  "ISSUE-103": [
    {
      type: "message",
      role: "assistant",
      content:
        "Recorded decision: page the auth on-call for sustained memory growth.",
    },
  ],
};

export function recordedTriageProvider(
  _script: Readonly<Record<string, readonly ResponsesItem[]>>,
): TriageResponsesSeam {
  throw new Error(
    "TODO: recordedTriageProvider - fail closed on unrecorded ids",
  );
}

export class AmbientTriageAgent {
  getCheckpointer(): MemorySaver {
    throw new Error("TODO: getCheckpointer");
  }
  getDownstream(): DownstreamLedger {
    throw new Error("TODO: getDownstream");
  }
  async triageIssue(_issue: IssueItem): Promise<TriageDraft | null> {
    throw new Error("TODO: triageIssue - invoke the real graph");
  }
  async runTriageBatch(_issues: IssueItem[]): Promise<number> {
    throw new Error("TODO: runTriageBatch - invoke the real graph");
  }
  async runWithKillAndResume(_issues: IssueItem[]): Promise<TriageEvidence> {
    throw new Error("TODO: runWithKillAndResume - checkpoint and resume");
  }
}
