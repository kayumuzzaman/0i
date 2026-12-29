/**
 * Lab 21: Ambient Overnight Triage Agent (TypeScript solution).
 *
 * A real LangGraph StateGraph with a MemorySaver checkpointer. The `publish`
 * node writes to a downstream ledger and then interrupts INSIDE the node, so
 * resuming replays the side effect — the genuine crash window. A local
 * idempotency guard plus downstream dedupe on the key keep exactly one draft.
 */

import {
  Annotation,
  Command,
  END,
  interrupt,
  MemorySaver,
  START,
  StateGraph,
} from "@langchain/langgraph";
import {
  type AgentMessage,
  fromResponsesItems,
  type ResponsesItem,
} from "../../../shared/agents/index.ts";
import { responsesSeamFromEnv } from "../../../shared/live/index.ts";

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

/** External system that deduplicates on the idempotency key. */
export interface DownstreamLedger {
  publish(key: string, draft: TriageDraft): { created: boolean };
  size(): number;
  keys(): string[];
}

export function createDownstreamLedger(): DownstreamLedger {
  const entries = new Map<string, TriageDraft>();
  return {
    publish: (key, draft) => {
      if (entries.has(key)) return { created: false };
      entries.set(key, draft);
      return { created: true };
    },
    size: () => entries.size,
    keys: () => [...entries.keys()],
  };
}

/** Typed recorded-provider seam for the classification decision. */
export interface TriageResponsesSeam {
  responses: {
    create(params: { model: string; input: AgentMessage[] }): Promise<{
      output: ResponsesItem[];
    }>;
  };
}

/** Extract the assistant's recorded decision from Responses wire items. */
export function textFromResponsesItems(
  items: readonly ResponsesItem[],
): string {
  return fromResponsesItems(items)
    .map((message) => message.content)
    .filter(Boolean)
    .join("\n");
}

/**
 * The shipped typed recording, keyed by issue id. Each value is recorded
 * Responses output, not a severity rule computed at run time.
 */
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

/** The instruction a live model gets with each issue (`LIVE=1` only). */
export const TRIAGE_SYSTEM =
  "You triage one Kestrel issue overnight. The issue arrives as JSON. Answer with one sentence that starts 'Decision:' and says what to do with it.";

/** Fail closed on an id that is not in the recording. */
export function recordedTriageProvider(
  script: Readonly<Record<string, readonly ResponsesItem[]>>,
): TriageResponsesSeam {
  return {
    responses: {
      create: async ({ input }) => {
        const issue = JSON.parse(input[0]?.content ?? "{}") as IssueItem;
        const items = script[issue.id];
        if (!items) {
          throw new Error(`No recorded triage response for issue ${issue.id}`);
        }
        return { output: [...items] };
      },
    },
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

const triageState = Annotation.Root({
  issues: Annotation<IssueItem[]>({
    reducer: (_a, b) => b,
    default: () => [],
  }),
  index: Annotation<number>({ reducer: (_a, b) => b, default: () => 0 }),
  completedIssueIds: Annotation<string[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  inbox: Annotation<TriageDraft[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  lastProcessedId: Annotation<string>({
    reducer: (_a, b) => b,
    default: () => "",
  }),
});

export class AmbientTriageAgent {
  public checkpoint: AgentCheckpoint;
  readonly provider: TriageResponsesSeam;
  readonly downstream: DownstreamLedger;
  readonly checkpointer: MemorySaver;
  readonly threadId: string;
  public replays = 0;
  public resumes = 0;

  constructor(
    initialCheckpoint?: AgentCheckpoint,
    options: TriageOptions = {},
  ) {
    this.checkpoint = initialCheckpoint
      ? structuredClone(initialCheckpoint)
      : { completedIssueIds: [], inbox: [] };
    this.provider =
      options.provider ??
      // Offline: the recording. With LIVE=1: a local model decides (shared/live).
      responsesSeamFromEnv(
        recordedTriageProvider(defaultTriageRecordings),
        TRIAGE_SYSTEM,
      );
    this.downstream = options.downstream ?? createDownstreamLedger();
    this.checkpointer = options.checkpointer ?? new MemorySaver();
    this.threadId =
      options.threadId ?? `triage-${Math.random().toString(36).slice(2)}`;
  }

  getCheckpointer(): MemorySaver {
    return this.checkpointer;
  }

  getDownstream(): DownstreamLedger {
    return this.downstream;
  }

  private buildGraph() {
    return new StateGraph(triageState)
      .addNode("classify", async (state) => {
        const issue = state.issues[state.index];
        if (!issue || state.completedIssueIds.includes(issue.id)) return {};
        const recorded = await this.provider.responses.create({
          model: "recorded-fixture",
          input: [{ role: "user", content: JSON.stringify(issue) }],
        });
        const action = textFromResponsesItems(recorded.output);
        if (!action) {
          throw new Error(
            `Recorded triage response for ${issue.id} has no assistant text`,
          );
        }
        return {
          inbox: [
            {
              issueId: issue.id,
              idempotencyKey: `triage_draft_${issue.id}`,
              proposedAction: action,
              status: "pending_approval" as const,
              timestamp: "2026-11-22T00:00:00Z",
            },
          ],
        };
      })
      .addNode("publish", (state) => {
        const issue = state.issues[state.index];
        if (!issue) return {};
        const key = `triage_draft_${issue.id}`;
        // Local idempotency guard: already-completed issues are never republished.
        if (state.completedIssueIds.includes(issue.id)) return {};
        const draft = state.inbox.find((d) => d.idempotencyKey === key);
        if (!draft) return {};
        const result = this.downstream.publish(key, draft);
        if (!result.created) this.replays += 1;
        // The crash window: the side effect happened, state is not committed.
        interrupt({ kind: "after-publish", issueId: issue.id });
        return {
          completedIssueIds: [issue.id],
          lastProcessedId: issue.id,
        };
      })
      .addNode("advance", (state) => ({ index: state.index + 1 }))
      .addEdge(START, "classify")
      .addEdge("classify", "publish")
      .addEdge("publish", "advance")
      .addConditionalEdges("advance", (state) =>
        state.index < state.issues.length ? "classify" : END,
      )
      .compile({ checkpointer: this.checkpointer });
  }

  /** Invoke with a fresh graph and resume every interrupt (process restart). */
  private async drive(
    issues: IssueItem[],
    seed: Pick<AgentCheckpoint, "completedIssueIds" | "inbox">,
  ): Promise<void> {
    const before = new Set(this.checkpoint.completedIssueIds);
    const initial = {
      issues,
      index: 0,
      completedIssueIds: [...seed.completedIssueIds],
      inbox: [...seed.inbox],
      lastProcessedId: this.checkpoint.lastProcessedId ?? "",
    };
    const config = {
      configurable: {
        thread_id: `${this.threadId}-drive-${Math.random().toString(36).slice(2)}`,
      },
    };
    let graph = this.buildGraph();
    let result = await graph.invoke(initial, config);
    let guard = 0;
    while ((result as Record<string, unknown>).__interrupt__ && guard < 100) {
      guard += 1;
      this.resumes += 1;
      // A new graph instance models a fresh worker after the previous died.
      graph = this.buildGraph();
      result = await graph.invoke(
        new Command({ resume: "worker-restarted" }),
        config,
      );
    }
    this.checkpoint = {
      completedIssueIds: (result.completedIssueIds as string[]) ?? [],
      inbox: (result.inbox as TriageDraft[]) ?? [],
      ...(result.lastProcessedId
        ? { lastProcessedId: result.lastProcessedId as string }
        : {}),
    };
    // Count only issues newly completed by this invocation.
    this.lastNewlyProcessed = this.checkpoint.completedIssueIds.filter(
      (id) => !before.has(id),
    ).length;
  }

  private lastNewlyProcessed = 0;

  async triageIssue(issue: IssueItem): Promise<TriageDraft | null> {
    await this.drive([issue], {
      completedIssueIds: this.checkpoint.completedIssueIds,
      inbox: this.checkpoint.inbox,
    });
    return (
      this.checkpoint.inbox.find((draft) => draft.issueId === issue.id) ?? null
    );
  }

  async runTriageBatch(issues: IssueItem[]): Promise<number> {
    await this.drive(issues, {
      completedIssueIds: this.checkpoint.completedIssueIds,
      inbox: this.checkpoint.inbox,
    });
    return this.lastNewlyProcessed;
  }

  /** Kill after the first publish, resume on a new worker, finish the batch. */
  async runWithKillAndResume(issues: IssueItem[]): Promise<TriageEvidence> {
    this.replays = 0;
    this.resumes = 0;
    const config = { configurable: { thread_id: `${this.threadId}-kill` } };
    const graph = this.buildGraph();
    const interrupted = await graph.invoke(
      {
        issues,
        index: 0,
        completedIssueIds: [],
        inbox: [],
        lastProcessedId: "",
      },
      config,
    );
    if (!(interrupted as Record<string, unknown>).__interrupt__) {
      throw new Error("Expected a mid-run interrupt after the first publish");
    }

    // PROCESS KILLED: build a brand-new graph over the same checkpointer and
    // the same downstream ledger, then resume from the saved checkpoint.
    let result = interrupted;
    let guard = 0;
    while ((result as Record<string, unknown>).__interrupt__ && guard < 100) {
      guard += 1;
      this.resumes += 1;
      const restarted = this.buildGraph();
      result = await restarted.invoke(
        new Command({ resume: "worker-restarted" }),
        config,
      );
    }

    this.checkpoint = {
      completedIssueIds: (result.completedIssueIds as string[]) ?? [],
      inbox: (result.inbox as TriageDraft[]) ?? [],
      ...(result.lastProcessedId
        ? { lastProcessedId: result.lastProcessedId as string }
        : {}),
    };

    // A resumed worker re-runs the whole batch: the guard must prevent drafts.
    const secondPass = await this.runTriageBatch(issues);

    return {
      inbox: this.checkpoint.inbox,
      completedIssueIds: this.checkpoint.completedIssueIds,
      downstreamSize: this.downstream.size(),
      downstreamKeys: this.downstream.keys(),
      replays: this.replays,
      resumes: this.resumes,
      ...(secondPass ? {} : {}),
    };
  }
}
