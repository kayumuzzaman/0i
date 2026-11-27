import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as AgentModule from "../solution/agent.ts";

const agentMod = await load<typeof AgentModule>("agent");

const SAMPLE_ISSUES: AgentModule.IssueItem[] = [
  {
    id: "ISSUE-101",
    title: "Postgres connection pool exhausted",
    description: "Services seeing connection timeouts during peak load",
    severity: "critical",
  },
  {
    id: "ISSUE-102",
    title: "Typo in footer link",
    description: "Terms link has broken anchor",
    severity: "low",
  },
  {
    id: "ISSUE-103",
    title: "High memory utilization in auth service",
    description: "Memory climbed to 92% over 4 hours",
    severity: "high",
  },
];

const firstIssue = SAMPLE_ISSUES[0];
if (!firstIssue) throw new Error("SAMPLE_ISSUES must contain a first issue");

describe("Lab 21: Ambient Overnight Triage Agent", () => {
  it("Checkpoint 1: triages issues into approval inbox with proposed actions", async () => {
    const agent = new agentMod.AmbientTriageAgent();
    const processed = await agent.runTriageBatch(SAMPLE_ISSUES);

    expect(processed).toBe(3);
    expect(agent.checkpoint.inbox).toHaveLength(3);
    expect(agent.checkpoint.completedIssueIds).toEqual([
      "ISSUE-101",
      "ISSUE-102",
      "ISSUE-103",
    ]);

    // The expected decision is read from the typed recording, not authored as
    // a severity rule. A changed recording changes this expectation and fails.
    const expected = new Map(
      SAMPLE_ISSUES.map((issue) => [
        issue.id,
        agentMod.textFromResponsesItems(
          agentMod.defaultTriageRecordings[issue.id],
        ),
      ]),
    );
    expect(new Set(expected.values()).size).toBe(3); // not one canned answer
    for (const draft of agent.checkpoint.inbox) {
      expect(draft.proposedAction).toBe(expected.get(draft.issueId));
      expect(draft.idempotencyKey).toBe(`triage_draft_${draft.issueId}`);
      expect(draft.status).toBe("pending_approval");
      expect(draft.timestamp).toBe("2026-11-22T00:00:00Z");
    }
  });

  it("fails closed on an issue id with no recorded response", async () => {
    const agent = new agentMod.AmbientTriageAgent();
    await expect(
      agent.triageIssue({
        id: "ISSUE-UNRECORDED",
        title: "Unknown",
        description: "Not in the recording",
        severity: "critical",
      }),
    ).rejects.toThrow("No recorded triage response for issue ISSUE-UNRECORDED");
  });

  it("Checkpoint 2: resumes after interruption without creating duplicate drafts", async () => {
    // 1. First agent processes only the first issue, then simulates worker termination
    const agent1 = new agentMod.AmbientTriageAgent();
    await agent1.triageIssue(firstIssue);
    expect(agent1.checkpoint.inbox).toHaveLength(1);

    const savedCheckpoint = JSON.parse(JSON.stringify(agent1.checkpoint));

    // 2. Second agent resumes from savedCheckpoint and runs the whole batch
    const agent2 = new agentMod.AmbientTriageAgent(savedCheckpoint);
    const newlyProcessed = await agent2.runTriageBatch(SAMPLE_ISSUES);

    expect(newlyProcessed).toBe(2); // Only ISSUE-102 and ISSUE-103 are newly processed!
    expect(agent2.checkpoint.inbox).toHaveLength(3);

    // Verify exactly one draft per issue exists in the inbox
    const issueIds = agent2.checkpoint.inbox.map((d) => d.issueId);
    expect(new Set(issueIds).size).toBe(3);
  });

  it("Checkpoint 3: idempotency keys prevent duplicate additions when re-triaging same issue", async () => {
    const agent = new agentMod.AmbientTriageAgent();
    await agent.triageIssue(firstIssue);
    expect(agent.checkpoint.inbox).toHaveLength(1);

    // Call triage on the exact same issue again
    const secondCall = await agent.triageIssue(firstIssue);
    expect(secondCall?.idempotencyKey).toBe("triage_draft_ISSUE-101");
    expect(agent.checkpoint.inbox).toHaveLength(1); // Still exactly 1!
  });
});

describe("Lab 21: real checkpointer, kill/resume and exactly one draft", () => {
  it("kills mid-run, resumes on a fresh graph, and publishes one draft per key", async () => {
    const downstream = agentMod.createDownstreamLedger();
    const agent = new agentMod.AmbientTriageAgent(undefined, {
      downstream,
      checkpointer: new MemorySaver(),
      threadId: "kill-resume-thread",
    });

    const evidence = await agent.runWithKillAndResume(SAMPLE_ISSUES);

    expect(evidence.resumes).toBeGreaterThanOrEqual(1);
    expect(evidence.replays).toBeGreaterThanOrEqual(1); // side effect was replayed
    expect(agentDownstreamKeys(evidence)).toEqual([
      "triage_draft_ISSUE-101",
      "triage_draft_ISSUE-102",
      "triage_draft_ISSUE-103",
    ]);
    expect(evidence.downstreamSize).toBe(3);
    expect(evidence.inbox).toHaveLength(3);
    const ids = evidence.inbox.map((draft) => draft.issueId);
    expect(new Set(ids).size).toBe(3); // exactly one draft per issue
  });

  it("a second pass over the same issues adds no drafts", async () => {
    const downstream = agentMod.createDownstreamLedger();
    const agent = new agentMod.AmbientTriageAgent(undefined, {
      downstream,
      threadId: "idempotent-pass-thread",
    });
    const first = await agent.runTriageBatch(SAMPLE_ISSUES);
    const second = await agent.runTriageBatch(SAMPLE_ISSUES);
    expect(first).toBe(3);
    expect(second).toBe(0);
    expect(agent.checkpoint.inbox).toHaveLength(3);
    expect(downstream.size()).toBe(3);
  });

  it("uses the recorded provider's proposal, not the authored fallback", async () => {
    const provider = {
      responses: {
        create: async ({ input }: { input: Array<{ content: string }> }) => ({
          output: [
            {
              type: "message",
              role: "assistant",
              content: `RECORDED ACTION for ${
                (JSON.parse(input[0]?.content ?? "{}") as { id: string }).id
              }`,
            },
          ],
        }),
      },
    };
    const agent = new agentMod.AmbientTriageAgent(undefined, {
      provider,
      threadId: "recorded-provider-thread",
    });
    await agent.runTriageBatch([SAMPLE_ISSUES[0]]);
    expect(agent.checkpoint.inbox[0]?.proposedAction).toBe(
      "RECORDED ACTION for ISSUE-101",
    );
  });
});

function agentDownstreamKeys(evidence: AgentModule.TriageEvidence): string[] {
  return [...evidence.downstreamKeys].sort();
}
