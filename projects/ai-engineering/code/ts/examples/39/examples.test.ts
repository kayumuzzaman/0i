import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AgentLoop,
  kestrelTools,
  type Message,
  type Model,
  RecordedModel,
} from "./lore_agent.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

/** A model that gives the next reply of a list, whatever it is asked. */
function scripted(replies: unknown[]) {
  const seen: Message[][] = [];
  const model: Model = {
    reply: async (messages) => {
      seen.push(messages.map((m) => ({ ...m })));
      return JSON.stringify(replies.shift());
    },
  };
  return { model, seen };
}

describe("Chapter 39 example: the agent loop", () => {
  it("matches its recording and the Python track", () => {
    const here = (name: string) =>
      readFileSync(new URL(name, import.meta.url), "utf8");
    const there = (name: string) =>
      readFileSync(
        new URL(`../../../py/examples/39/${name}`, import.meta.url),
        "utf8",
      );
    expect(run(["examples/39/lore_agent.ts"])).toBe(here("lore_agent.txt"));
    expect(here("lore_agent.txt")).toBe(there("lore_agent.txt"));
    expect(here("recordings.json")).toBe(there("recordings.json"));
  });

  it("sends the tool result back to the model", async () => {
    const { model, seen } = scripted([
      { tool: "query_metrics", arguments: { service: "a" } },
      { answer: "ok" },
    ]);
    const turn = await new AgentLoop(model, kestrelTools({}), "q").run();
    expect(turn.status).toBe("completed");
    expect(seen[1]?.at(-1)?.content).toContain("p99_ms");
  });

  it("waits for approval and acts once for a repeated key", async () => {
    const counts: Record<string, number> = {};
    const { model } = scripted([
      { tool: "restart_service", arguments: { deployment: "x" } },
      { answer: "done" },
    ]);
    const agent = new AgentLoop(model, kestrelTools(counts), "q");
    expect((await agent.run()).status).toBe("paused_for_approval");
    expect(counts).toEqual({});
    const first = await agent.decide(true, "k");
    expect(await agent.decide(true, "k")).toBe(first);
    expect(counts).toEqual({ restart_service: 1 });
  });

  it("stops at the budget", async () => {
    const call = { tool: "search_docs", arguments: { query: "x" } };
    const { model } = scripted(Array(9).fill(call));
    const turn = await new AgentLoop(model, kestrelTools({}), "q", 3).run();
    expect(turn.status).toBe("budget_exhausted");
    expect(turn.steps).toHaveLength(3);
  });

  it("refuses to answer a request nobody recorded", async () => {
    await expect(
      new RecordedModel({}).reply([{ role: "user", content: "x" }]),
    ).rejects.toThrow(/no recording/);
  });
});
