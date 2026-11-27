import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type { ToolDefinition } from "../../../shared/agents/index.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 21.2: Dynamic Agent Steering & Tool Registration", () => {
  it("injects steering directives and registers tools dynamically mid-session", async () => {
    const searchTool: ToolDefinition = {
      name: "search_docs",
      description: "Search internal docs",
      parameters: { type: "object", properties: { q: { type: "string" } } },
      execute: () => "search results",
    };

    const session = new ex.SteerableAgentSession([searchTool]);

    // Initial step
    const step1 = await session.step("Triage INC-101");
    expect(step1.activeDirectives).toEqual([]);
    expect(step1.availableTools).toEqual(["search_docs"]);

    // Mid-session steering
    session.steer("Prioritize customer-impacting database timeouts");
    const step2 = await session.step("Analyze root cause");
    expect(step2.activeDirectives).toEqual([
      "Prioritize customer-impacting database timeouts",
    ]);
    expect(step2.response).toContain(
      "Prioritize customer-impacting database timeouts",
    );

    // Dynamic tool registration mid-session
    const restartTool: ToolDefinition = {
      name: "restart_service",
      description: "Restart a backend service",
      parameters: {
        type: "object",
        properties: { service: { type: "string" } },
      },
      execute: () => "restarted",
    };
    session.registerTool(restartTool);

    const step3 = await session.step("Execute remediation");
    expect(step3.availableTools).toEqual(["search_docs", "restart_service"]);
    expect(step3.activeDirectives.length).toBe(1);
  });
});
