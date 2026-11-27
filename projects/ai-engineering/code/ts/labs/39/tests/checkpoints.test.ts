import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/agent_tool_loop.ts";

const labMod = await load<typeof LabModule>("agent_tool_loop");

describe("Lab 39: ReAct Agent Tool Loop with Human Approvals & Idempotency", () => {
  it("Checkpoint 1: executes safe read tools automatically in agent loop", () => {
    const loop = new labMod.AgentToolLoop();
    loop.registerTool({
      name: "fetch_logs",
      description: "Fetch container logs",
      isDangerous: false,
      execute: (args) => `Logs for ${args.pod}: OOMKilled at 10:14`,
    });

    const turn = loop.runTurn("Check crash logs", {
      name: "fetch_logs",
      args: { pod: "billing-worker" },
    });

    expect(turn.status).toBe("FINISHED");
    expect(turn.step.observation).toBe(
      "Logs for billing-worker: OOMKilled at 10:14",
    );
    expect(loop.status).toBe("FINISHED");
  });

  it("Checkpoint 2: pauses execution on dangerous tools and enters WAITING_APPROVAL", () => {
    const loop = new labMod.AgentToolLoop();
    loop.registerTool({
      name: "drop_partition",
      description: "Drop table partition",
      isDangerous: true,
      execute: (args) => `Dropped partition ${args.partition}`,
    });

    const turn = loop.runTurn("Drop old partition", {
      name: "drop_partition",
      args: { partition: "p_2024_01" },
    });

    expect(turn.status).toBe("WAITING_APPROVAL");
    expect(loop.status).toBe("WAITING_APPROVAL");
    expect(loop.pendingApproval).not.toBeNull();
    expect(loop.pendingApproval?.tool).toBe("drop_partition");
  });

  it("Checkpoint 3: resolves approval and enforces idempotent execution", () => {
    const loop = new labMod.AgentToolLoop();
    let execCount = 0;
    loop.registerTool({
      name: "scale_cluster",
      description: "Scale cluster nodes",
      isDangerous: true,
      execute: (args) => {
        execCount++;
        return `Cluster scaled to ${args.nodes} nodes (run #${execCount})`;
      },
    });

    const _turn = loop.runTurn("Scale nodes", {
      name: "scale_cluster",
      args: { nodes: 10 },
    });

    const callId = loop.pendingApproval?.callId;
    if (!callId) throw new Error("expected a pending approval");
    const key = "key-scale-nodes-10";

    const step = loop.resolveApproval(callId, true, key);
    expect(step.observation).toContain("run #1");
    expect(loop.status).toBe("FINISHED");

    // Second turn with identical key re-executes idempotently without incrementing execCount
    const _turn2 = loop.runTurn("Scale nodes again", {
      name: "scale_cluster",
      args: { nodes: 10 },
    });
    const callId2 = loop.pendingApproval?.callId;
    if (!callId2) throw new Error("expected a second pending approval");
    const step2 = loop.resolveApproval(callId2, true, key);
    expect(step2.observation).toContain("run #1");
    expect(execCount).toBe(1);
  });
});
