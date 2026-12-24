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

  const restart = (
    execute: () => string,
    store?: LabModule.IdempotencyStore,
  ) => {
    const loop = new labMod.AgentToolLoop(store);
    loop.registerTool({
      name: "restart",
      description: "Restart a service",
      isDangerous: true,
      execute,
    });
    const plan = (service: string) => {
      loop.runTurn("Restart", { name: "restart", args: { service } });
      return loop.pendingApproval?.callId ?? "";
    };
    return { loop, plan };
  };
  const statusOf = (fn: () => unknown): number | undefined => {
    try {
      fn();
    } catch (err) {
      return (err as LabModule.IdempotencyError).status;
    }
    return undefined;
  };

  it("Checkpoint 3: requires an idempotency key to run a mutation", () => {
    let runs = 0;
    const { loop, plan } = restart(() => `run ${++runs}`);
    const callId = plan("auth");
    expect(statusOf(() => loop.resolveApproval(callId, true, ""))).toBe(400);
    expect(runs).toBe(0);
  });

  it("Checkpoint 3: answers a retried approval from the store", () => {
    let runs = 0;
    const { loop, plan } = restart(() => `run ${++runs}`);
    const callId = plan("auth");
    const first = loop.resolveApproval(callId, true, "k1");
    // The response was lost, so the client sends the same request again.
    expect(loop.resolveApproval(callId, true, "k1").observation).toBe(
      first.observation,
    );
    expect(runs).toBe(1);
  });

  it("Checkpoint 3: refuses a reused key with another payload (422)", () => {
    let runs = 0;
    const { loop, plan } = restart(() => `run ${++runs}`);
    loop.resolveApproval(plan("auth"), true, "k1");
    const other = plan("billing");
    expect(statusOf(() => loop.resolveApproval(other, true, "k1"))).toBe(422);
    expect(runs).toBe(1);
  });

  it("Checkpoint 3: answers 409 while the first request is still running", () => {
    let runs = 0;
    let inner: number | undefined;
    let callId = "";
    const made = restart(() => {
      runs++;
      inner = statusOf(() => made.loop.resolveApproval(callId, true, "k1"));
      return "ok";
    });
    callId = made.plan("auth");
    made.loop.resolveApproval(callId, true, "k1");
    expect(inner).toBe(409);
    expect(runs).toBe(1);
  });

  it("Checkpoint 3: never reruns an action whose result was not recorded", () => {
    let runs = 0;
    const records = new Map<string, LabModule.IdempotencyRecord>();
    // The process dies after the restart, before the result is saved.
    const dying: LabModule.IdempotencyStore = {
      get: (key) => records.get(key),
      set: (key, record) => {
        if (record.observation !== undefined) throw new Error("crash");
        records.set(key, record);
      },
    };
    const before = restart(() => `run ${++runs}`, dying);
    const callId = before.plan("auth");
    expect(() => before.loop.resolveApproval(callId, true, "k1")).toThrow(
      "crash",
    );

    const after = restart(() => `run ${++runs}`, records);
    const again = after.plan("auth");
    expect(statusOf(() => after.loop.resolveApproval(again, true, "k1"))).toBe(
      409,
    );
    expect(runs).toBe(1);
  });
});
