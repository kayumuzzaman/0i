import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/multi_agent_supervisor.ts";

const labMod = await load<typeof LabModule>("multi_agent_supervisor");

describe("Lab 20: Multi-Agent Supervisor", () => {
  it("Checkpoint 1: registers worker roles and routes tasks", async () => {
    const supervisor = new labMod.MultiAgentSupervisor();
    supervisor.registerWorker("echo", (prompt) => `ECHO: ${prompt}`);

    const res = await supervisor.routeTask("echo", "Hello agent");
    expect(res).toBe("ECHO: Hello agent");

    await expect(supervisor.routeTask("unknown", "test")).rejects.toThrow(
      /unknown/,
    );
  });

  it("Checkpoint 2: shares context between workers across steps", async () => {
    const supervisor = new labMod.MultiAgentSupervisor();
    supervisor.setSharedContext("project_name", "Kestrel Lore");

    supervisor.registerWorker("researcher", (_prompt, ctx) => {
      return `Found docs for ${ctx.project_name}`;
    });

    const res = await supervisor.routeTask("researcher", "find docs");
    expect(res).toBe("Found docs for Kestrel Lore");
  });

  it("Checkpoint 3: executes multi-step workflow and consolidates summary", async () => {
    const supervisor = new labMod.MultiAgentSupervisor();

    supervisor.registerWorker("analyst", (prompt) => `Analysis: ${prompt}`);
    supervisor.registerWorker(
      "coder",
      (_prompt, ctx) => `Code based on ${ctx.analysis_step}`,
    );

    const steps = [
      {
        role: "analyst",
        prompt: "Evaluate user churn",
        outputKey: "analysis_step",
      },
      {
        role: "coder",
        prompt: "Write churn prediction script",
        outputKey: "code_step",
      },
    ];

    const workflow = await supervisor.runWorkflow(steps);
    expect(workflow.results.analysis_step).toBe(
      "Analysis: Evaluate user churn",
    );
    expect(workflow.results.code_step).toContain(
      "Code based on Analysis: Evaluate user churn",
    );
    expect(workflow.finalSummary).toContain("Workflow completed with 2 steps");
  });
});

describe("Lab 20: real LangGraph supervisor runtime", () => {
  function setup() {
    const supervisor = new labMod.MultiAgentSupervisor();
    supervisor.registerWorker("alpha", (prompt) => `ALPHA:${prompt}`);
    supervisor.registerWorker("beta", (prompt) => `BETA:${prompt}`);
    const steps = [
      { role: "alpha", prompt: "first", outputKey: "one" },
      { role: "beta", prompt: "second", outputKey: "two" },
    ];
    return { supervisor, steps };
  }

  function route(role: string, id: string) {
    return [
      {
        type: "function_call",
        call_id: id,
        name: "route_to_worker",
        arguments: JSON.stringify({ role }),
      },
    ];
  }

  it("routes workers from the recorded provider, not a hard-coded order", async () => {
    const { supervisor, steps } = setup();
    const provider = labMod.recordedRoutingProvider([
      route("beta", "r1"),
      route("alpha", "r2"),
    ]);

    const result = await supervisor.runWorkflow(steps, {
      threadId: "route-thread",
      routingProvider: provider,
    });

    expect(result.order).toEqual(["beta", "alpha"]);
    expect(result.results.one).toBe("BETA:first");
    expect(result.results.two).toBe("ALPHA:second");
    expect(provider.calls).toHaveLength(2);
  });

  it("uses the provider given to the constructor, and that of the run before it", async () => {
    const own = labMod.recordedRoutingProvider([
      route("beta", "c1"),
      route("alpha", "c2"),
    ]);
    const supervisor = new labMod.MultiAgentSupervisor(own);
    supervisor.registerWorker("alpha", (prompt) => `ALPHA:${prompt}`);
    supervisor.registerWorker("beta", (prompt) => `BETA:${prompt}`);
    const { steps } = setup();

    const result = await supervisor.runWorkflow(steps);
    expect(result.order).toEqual(["beta", "alpha"]);
    expect(own.calls).toHaveLength(2);

    const other = await supervisor.runWorkflow(steps, {
      threadId: "other-run",
      routingProvider: labMod.recordedRoutingProvider([
        route("alpha", "o1"),
        route("alpha", "o2"),
      ]),
    });
    expect(other.order).toEqual(["alpha", "alpha"]);
    expect(own.calls).toHaveLength(2);
  });

  it("runs a routed task inside the graph, so its output is in a checkpoint", async () => {
    const { supervisor } = setup();
    await supervisor.routeTask("alpha", "one task");
    const saved: string[] = [];
    for await (const tuple of supervisor.getCheckpointer().list({})) {
      saved.push(JSON.stringify(tuple.checkpoint.channel_values));
    }
    expect(saved.join("\n")).toContain("ALPHA:one task");

    supervisor.registerWorker("broken", () => {
      throw new Error("worker failed");
    });
    await expect(supervisor.routeTask("broken", "x")).rejects.toThrow(
      "worker failed",
    );
  });

  it("persists graph state in a real checkpointer", async () => {
    const { supervisor, steps } = setup();
    const result = await supervisor.runWorkflow(steps, {
      threadId: "checkpoint-thread",
    });
    const saved = await supervisor
      .getCheckpointer()
      .getTuple({ configurable: { thread_id: result.threadId } });
    expect(saved).toBeDefined();
    const values = saved?.checkpoint?.channel_values as
      | Record<string, unknown>
      | undefined;
    expect(values?.stepIndex).toBe(2);
    expect(values?.order).toEqual(["alpha", "beta"]);
  });

  it("a different recording produces a different workflow", async () => {
    const { supervisor, steps } = setup();
    const recordingA = await supervisor.runWorkflow(steps, {
      threadId: "recording-a",
      routingProvider: labMod.recordedRoutingProvider([
        route("alpha", "a1"),
        route("beta", "a2"),
      ]),
    });
    const recordingB = await supervisor.runWorkflow(steps, {
      threadId: "recording-b",
      routingProvider: labMod.recordedRoutingProvider([
        route("beta", "b1"),
        route("alpha", "b2"),
      ]),
    });
    expect(recordingA.order).not.toEqual(recordingB.order);
  });
});
