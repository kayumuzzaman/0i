import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  type AgentMessage,
  MockAgentProvider,
  type ToolDefinition,
  ToolRegistry,
  toAnthropicTools,
  toOpenAITools,
} from "../../../shared/agents/index.ts";
import type * as Tools from "../solution/tools.ts";

const tools = await load<typeof Tools>("tools");

describe("Lab 16: Checkpoint 1 - search_issues tool", () => {
  it("defines valid schema for search_issues", () => {
    const tool = tools.createSearchIssuesTool();
    expect(tool.name).toBe("search_issues");
    expect(tool.parameters.type).toBe("object");
    expect(tool.parameters.required).toContain("query");
    expect(tool.parameters.properties?.query).toBeDefined();
  });

  it("searches Kestrel issues by keyword and honors limit", async () => {
    const tool = tools.createSearchIssuesTool();
    const result = (await tool.execute({ query: "workspace", limit: 2 })) as {
      count: number;
      totalMatches: number;
      issues: Array<{ id: string; title: string }>;
    };

    expect(result.count).toBeLessThanOrEqual(2);
    expect(result.totalMatches).toBeGreaterThan(0);
    expect(result.issues.length).toBe(result.count);
    expect(result.issues[0]?.id).toMatch(/^KES-ISSUE-/);
  });

  it("validates missing parameters via ToolRegistry", async () => {
    const registry = new ToolRegistry().register(
      tools.createSearchIssuesTool(),
    );
    const res = await registry.execute({
      id: "call-1",
      name: "search_issues",
      arguments: {},
    });

    expect(res.isError).toBe(true);
    expect(res.error).toContain("Missing required parameter");
  });
});

describe("Lab 16: Checkpoint 2 - Safe read-only text-to-SQL", () => {
  it("identifies safe SELECT and CTE statements", () => {
    expect(
      tools.isSafeReadOnlySql("SELECT id, title FROM issues LIMIT 5").safe,
    ).toBe(true);
    expect(
      tools.isSafeReadOnlySql(
        "WITH open_issues AS (SELECT * FROM issues WHERE status = 'open') SELECT count(*) FROM open_issues",
      ).safe,
    ).toBe(true);
    expect(
      tools.isSafeReadOnlySql("EXPLAIN QUERY PLAN SELECT * FROM incidents")
        .safe,
    ).toBe(true);
  });

  it("does not reject valid reads that mention write keywords in literals", () => {
    // A keyword-only blocklist used to reject these; quoted text is data, not SQL.
    expect(
      tools.isSafeReadOnlySql(
        "SELECT * FROM issues WHERE title LIKE '%update%'",
      ).safe,
    ).toBe(true);
    expect(
      tools.isSafeReadOnlySql(
        "SELECT replace(title, 'a', 'b') AS fixed FROM issues",
      ).safe,
    ).toBe(true);
    expect(
      tools.isSafeReadOnlySql('SELECT "update log" FROM issues').safe,
    ).toBe(true);
  });

  it("blocks destructive SQL operations and multiple statements", () => {
    expect(tools.isSafeReadOnlySql("DROP TABLE issues").safe).toBe(false);
    expect(
      tools.isSafeReadOnlySql("DELETE FROM issues WHERE id = 'KES-ISSUE-001'")
        .safe,
    ).toBe(false);
    expect(
      tools.isSafeReadOnlySql("ALTER TABLE issues ADD COLUMN hack TEXT").safe,
    ).toBe(false);
    expect(
      tools.isSafeReadOnlySql("UPDATE incidents SET severity = 'SEV1'").safe,
    ).toBe(false);
    expect(
      tools.isSafeReadOnlySql("INSERT INTO issues (id) VALUES ('x')").safe,
    ).toBe(false);
    expect(tools.isSafeReadOnlySql("TRUNCATE TABLE incidents").safe).toBe(
      false,
    );
    expect(
      tools.isSafeReadOnlySql("SELECT * FROM issues; DROP TABLE issues").safe,
    ).toBe(false);
    expect(tools.isSafeReadOnlySql("").safe).toBe(false);
  });

  it("executes safe SQL queries against seeded database", async () => {
    const sqlTool = tools.createSqlTool();
    const res = (await sqlTool.execute({
      query: "SELECT count(*) as total FROM issues",
    })) as { rowCount: number; rows: Array<{ total: number }> };

    expect(res.rowCount).toBe(1);
    expect(res.rows[0]?.total).toBeGreaterThan(0);
  });

  it("parses the incidents CSV without column-shift (quoted commas)", async () => {
    const sqlTool = tools.createSqlTool();
    const res = (await sqlTool.execute({
      query: "SELECT DISTINCT severity FROM incidents ORDER BY severity",
    })) as { rows: Array<{ severity: string }> };

    const severities = res.rows.map((r) => r.severity);
    // Every value must be a real severity code. A naive split(",") would leak
    // mitigation/summary text into this column for rows with quoted commas.
    for (const sev of severities) {
      expect(sev).toMatch(/^SEV[0-9]$/);
    }
    expect(severities).toContain("SEV3");
  });

  it("rejects destructive query when executed via ToolRegistry", async () => {
    const registry = new ToolRegistry().register(tools.createSqlTool());
    const res = await registry.execute({
      id: "call-sql-1",
      name: "query_sql",
      arguments: { query: "DELETE FROM incidents" },
    });

    expect(res.isError).toBe(true);
    expect(res.error).toContain("forbidden");
  });
});

describe("Lab 16: Checkpoint 3 - Multi-turn agent loop", () => {
  it("runs a complete tool round-trip with mock provider", async () => {
    const registry = new ToolRegistry()
      .register(tools.createSearchIssuesTool())
      .register(tools.createSqlTool());

    const scriptedResponses: AgentMessage[] = [
      // Turn 1: Model issues a tool call
      {
        role: "assistant",
        content: "Let me search for workspace issues.",
        thinking:
          "The user is asking about workspace bugs, I will invoke search_issues.",
        toolCalls: [
          {
            id: "call-test-1",
            name: "search_issues",
            arguments: { query: "workspace", limit: 1 },
          },
        ],
      },
      // Turn 2: Model finishes with final answer
      {
        role: "assistant",
        content: "Found issue KES-ISSUE-001 regarding workspace status filter.",
      },
    ];

    const provider = new MockAgentProvider(scriptedResponses);
    const initialMessages: AgentMessage[] = [
      { role: "user", content: "Are there any bugs with workspaces?" },
    ];

    const state = await tools.runAgentTurn({
      registry,
      provider,
      messages: initialMessages,
      maxSteps: 5,
    });

    expect(state.status).toBe("completed");
    expect(state.step).toBe(2);
    expect(state.messages.length).toBe(4);
    // user -> assistant (tool call) -> tool result -> assistant (final)
    expect(state.messages[0]?.role).toBe("user");
    expect(state.messages[1]?.role).toBe("assistant");
    expect(state.messages[2]?.role).toBe("tool");
    expect(state.messages[2]?.toolResult?.name).toBe("search_issues");
    expect(state.messages[2]?.toolResult?.isError).toBe(false);
    expect(state.messages[3]?.role).toBe("assistant");
    expect(state.messages[3]?.content).toContain("KES-ISSUE-001");
  });

  it("stops with budget_exceeded when tool loops exceed maxSteps", async () => {
    const registry = new ToolRegistry().register(
      tools.createSearchIssuesTool(),
    );

    // Endless tool caller
    const endlessLoopProvider = {
      generateNext: async () => ({
        role: "assistant" as const,
        content: "Searching again...",
        toolCalls: [
          {
            id: "call-loop",
            name: "search_issues",
            arguments: { query: "loop" },
          },
        ],
      }),
    };

    const state = await tools.runAgentTurn({
      registry,
      provider: endlessLoopProvider,
      messages: [{ role: "user", content: "Loop forever" }],
      maxSteps: 3,
    });

    expect(state.status).toBe("budget_exceeded");
    expect(state.step).toBe(3);
  });
});

describe("Lab 16: Checkpoint 4 - Format converters", () => {
  it("converts tools to OpenAI and Anthropic schemas", () => {
    const search = tools.createSearchIssuesTool();
    const sql = tools.createSqlTool();
    const list = [search, sql];

    const openAiTools = toOpenAITools(list);
    expect(openAiTools.length).toBe(2);
    expect(openAiTools[0]?.type).toBe("function");
    expect(openAiTools[0]?.function.name).toBe("search_issues");

    const anthropicTools = toAnthropicTools(list);
    expect(anthropicTools.length).toBe(2);
    expect(anthropicTools[0]?.name).toBe("search_issues");
    expect(anthropicTools[0]?.input_schema).toBeDefined();
  });
});

describe("Lab 16: Checkpoint 5 - recorded Responses provider seam", () => {
  it("executes tool calls recorded as Responses function_call items", async () => {
    const registry = new ToolRegistry().register(
      tools.createSearchIssuesTool(),
    );
    const provider = tools.recordedResponsesProvider([
      [
        {
          type: "function_call",
          call_id: "call_r1",
          name: "search_issues",
          arguments: '{"query":"workspace","limit":1}',
        },
      ],
      [
        {
          type: "message",
          role: "assistant",
          content: "Found a workspace issue.",
        },
      ],
    ]);

    const state = await tools.runAgentTurnWithResponses({
      registry,
      provider,
      tools: [tools.createSearchIssuesTool() as ToolDefinition],
      messages: [{ role: "user", content: "Any workspace bugs?" }],
      maxSteps: 5,
    });

    expect(state.status).toBe("completed");
    expect(state.step).toBe(2);
    expect(state.messages[2]?.role).toBe("tool");
    expect(state.messages[2]?.toolResult?.isError).toBe(false);
    // The provider really received a function_call_output carrying the result.
    const secondRequest = provider.calls[1]?.input as Array<{ type: string }>;
    expect(secondRequest.some((i) => i.type === "function_call_output")).toBe(
      true,
    );
  });

  it("runs the call of a turn that also holds reasoning and text", async () => {
    const registry = new ToolRegistry().register(
      tools.createSearchIssuesTool(),
    );
    const text = (value: string) => ({
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: value }],
    });
    const provider = tools.recordedResponsesProvider([
      [
        { type: "reasoning", id: "rs_1", summary: [] },
        text("I will look."),
        {
          type: "function_call",
          call_id: "call_r1",
          name: "search_issues",
          arguments: '{"query":"workspace","limit":1}',
        },
      ],
      [text("Found a workspace issue.")],
    ]);
    const state = await tools.runAgentTurnWithResponses({
      registry,
      provider,
      tools: [tools.createSearchIssuesTool() as ToolDefinition],
      messages: [{ role: "user", content: "Any workspace bugs?" }],
    });
    expect(state.status).toBe("completed");
    expect(state.step).toBe(2);
    expect(state.messages.some((m) => m.role === "tool")).toBe(true);
    expect(state.messages.at(-1)?.content).toBe("Found a workspace issue.");
  });
});
