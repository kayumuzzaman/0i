"""Lab 16: Checkpoint tests (Python track).

The TypeScript twin is in ``code/ts/labs/16/tests/checkpoints.test.ts``, and the
two agree name for name, argument for argument, and value for value.
"""

from __future__ import annotations

import re

from bookrun.target import load
from shared.agents import (
    AgentMessage,
    MockAgentProvider,
    ToolRegistry,
    to_anthropic_tools,
    to_openai_tools,
)

tools = load("tools")


class TestCheckpoint1SearchIssues:
    def test_defines_valid_schema(self) -> None:
        tool = tools.create_search_issues_tool()
        assert tool["name"] == "search_issues"
        assert tool["parameters"]["type"] == "object"
        assert "query" in tool["parameters"].get("required", [])
        assert "query" in tool["parameters"].get("properties", {})

    def test_searches_issues_and_honors_limit(self) -> None:
        tool = tools.create_search_issues_tool()
        res = tool["execute"]({"query": "workspace", "limit": 2})
        assert res["count"] <= 2
        assert res["totalMatches"] > 0
        assert len(res["issues"]) == res["count"]
        assert res["issues"][0]["id"].startswith("KES-ISSUE-")

    def test_validates_missing_parameters(self) -> None:
        registry = ToolRegistry().register(tools.create_search_issues_tool())
        res = registry.execute(
            {"id": "call-1", "name": "search_issues", "arguments": {}}
        )
        assert res.get("isError") is True
        assert res.get("error") is not None
        assert "Missing required parameter" in (res.get("error") or "")


class TestCheckpoint2SafeSql:
    def test_identifies_safe_statements(self) -> None:
        safe, _ = tools.is_safe_read_only_sql("SELECT id, title FROM issues LIMIT 5")
        assert safe is True

        safe_cte, _ = tools.is_safe_read_only_sql(
            "WITH open_issues AS (SELECT * FROM issues WHERE status = 'open') SELECT count(*) FROM open_issues"
        )
        assert safe_cte is True

        safe_explain, _ = tools.is_safe_read_only_sql("EXPLAIN QUERY PLAN SELECT * FROM incidents")
        assert safe_explain is True

    def test_valid_reads_with_write_keywords_in_literals(self) -> None:
        """Quoted text is data, not a write statement; the guard must not reject it."""
        for stmt in [
            "SELECT * FROM issues WHERE title LIKE '%update%'",
            "SELECT replace(title, 'a', 'b') AS fixed FROM issues",
            'SELECT "update log" FROM issues',
        ]:
            safe, reason = tools.is_safe_read_only_sql(stmt)
            assert safe is True, f"{stmt!r} was rejected: {reason}"

    def test_blocks_destructive_sql(self) -> None:
        for stmt in [
            "DROP TABLE issues",
            "DELETE FROM issues WHERE id = 'KES-ISSUE-001'",
            "ALTER TABLE issues ADD COLUMN hack TEXT",
            "UPDATE incidents SET severity = 'SEV1'",
            "INSERT INTO issues (id) VALUES ('x')",
            "TRUNCATE TABLE incidents",
            "SELECT * FROM issues; DROP TABLE issues",
            "",
        ]:
            safe, reason = tools.is_safe_read_only_sql(stmt)
            assert safe is False
            assert reason is not None

    def test_executes_safe_sql_against_database(self) -> None:
        sql_tool = tools.create_sql_tool()
        res = sql_tool["execute"]({"query": "SELECT count(*) as total FROM issues"})
        assert res["rowCount"] == 1
        assert res["rows"][0]["total"] > 0

    def test_parses_incidents_csv_without_column_shift(self) -> None:
        sql_tool = tools.create_sql_tool()
        res = sql_tool["execute"](
            {"query": "SELECT DISTINCT severity FROM incidents ORDER BY severity"}
        )
        severities = [r["severity"] for r in res["rows"]]
        # Every value must be a real severity code; quoted commas in the
        # summary/mitigation fields must not leak into this column.
        for sev in severities:
            assert re.fullmatch(r"SEV[0-9]", sev), f"bad severity: {sev!r}"
        assert "SEV3" in severities

    def test_rejects_destructive_query_via_registry(self) -> None:
        registry = ToolRegistry().register(tools.create_sql_tool())
        res = registry.execute(
            {
                "id": "call-sql-1",
                "name": "query_sql",
                "arguments": {"query": "DELETE FROM incidents"},
            }
        )
        assert res.get("isError") is True
        assert res.get("error") is not None
        assert "forbidden" in (res.get("error") or "").lower()


class TestCheckpoint3AgentLoop:
    def test_runs_tool_roundtrip(self) -> None:
        registry = (
            ToolRegistry()
            .register(tools.create_search_issues_tool())
            .register(tools.create_sql_tool())
        )

        scripted: list[AgentMessage] = [
            {
                "role": "assistant",
                "content": "Let me search for workspace issues.",
                "thinking": "The user is asking about workspace bugs, I will invoke search_issues.",
                "toolCalls": [
                    {
                        "id": "call-test-1",
                        "name": "search_issues",
                        "arguments": {"query": "workspace", "limit": 1},
                    }
                ],
            },
            {
                "role": "assistant",
                "content": "Found issue KES-ISSUE-001 regarding workspace status filter.",
            },
        ]

        provider = MockAgentProvider(scripted)
        state = tools.run_agent_turn(
            registry=registry,
            provider=provider,
            messages=[{"role": "user", "content": "Are there any bugs with workspaces?"}],
            max_steps=5,
        )

        assert state.get("status") == "completed"
        assert state.get("step") == 2
        assert len(state.get("messages", [])) == 4
        messages = state["messages"]
        assert messages[0]["role"] == "user"
        assert messages[1]["role"] == "assistant"
        assert messages[2]["role"] == "tool"
        assert messages[2].get("toolResult") is not None
        assert messages[2]["toolResult"]["name"] == "search_issues"
        assert messages[2]["toolResult"].get("isError") is False
        assert messages[3]["role"] == "assistant"
        assert "KES-ISSUE-001" in messages[3]["content"]

    def test_runs_two_tools_that_the_model_asked_for_in_one_turn(self) -> None:
        # The registry runs the calls of one turn in threads, and each tool has to allow that.
        registry = (
            ToolRegistry()
            .register(tools.create_search_issues_tool())
            .register(tools.create_sql_tool())
        )
        query = "SELECT COUNT(*) AS n FROM incidents"

        class TwoCallsProvider:
            def generate_next(self, history: list[AgentMessage]) -> AgentMessage:
                if len(history) > 1:
                    return {"role": "assistant", "content": "Done."}
                return {
                    "role": "assistant",
                    "content": "",
                    "toolCalls": [
                        {"id": "c1", "name": "search_issues", "arguments": {"query": "kafka"}},
                        {"id": "c2", "name": "query_sql", "arguments": {"query": query}},
                    ],
                }

        state = tools.run_agent_turn(
            registry=registry,
            provider=TwoCallsProvider(),
            messages=[{"role": "user", "content": "Two things"}],
        )
        assert state["status"] == "completed"
        results = [m["content"] for m in state["messages"] if m["role"] == "tool"]
        assert len(results) == 2
        assert not any('"error"' in content for content in results), results

    def test_stops_on_budget_exceeded(self) -> None:
        registry = ToolRegistry().register(tools.create_search_issues_tool())

        class EndlessProvider:
            def generate_next(self, history: list[AgentMessage]) -> AgentMessage:
                return {
                    "role": "assistant",
                    "content": "Looping...",
                    "toolCalls": [
                        {"id": "call-loop", "name": "search_issues", "arguments": {"query": "loop"}}
                    ],
                }

        state = tools.run_agent_turn(
            registry=registry,
            provider=EndlessProvider(),
            messages=[{"role": "user", "content": "Loop"}],
            max_steps=3,
        )

        assert state.get("status") == "budget_exceeded"
        assert state.get("step") == 3


class TestCheckpoint4FormatConverters:
    def test_converts_tools_to_schemas(self) -> None:
        search = tools.create_search_issues_tool()
        sql = tools.create_sql_tool()
        tool_list = [search, sql]

        openai_tools = to_openai_tools(tool_list)
        assert len(openai_tools) == 2
        assert openai_tools[0]["type"] == "function"
        assert openai_tools[0]["function"]["name"] == "search_issues"

        anthropic_tools = to_anthropic_tools(tool_list)
        assert len(anthropic_tools) == 2
        assert anthropic_tools[0]["name"] == "search_issues"
        assert "input_schema" in anthropic_tools[0]


class TestCheckpoint5RecordedResponsesSeam:
    def test_executes_tool_calls_recorded_as_responses_items(self) -> None:
        registry = ToolRegistry().register(tools.create_search_issues_tool())
        provider = tools.recorded_responses_provider(
            [
                [
                    {
                        "type": "function_call",
                        "call_id": "call_r1",
                        "name": "search_issues",
                        "arguments": '{"query":"workspace","limit":1}',
                    }
                ],
                [
                    {
                        "type": "message",
                        "role": "assistant",
                        "content": "Found a workspace issue.",
                    }
                ],
            ]
        )
        state = tools.run_agent_turn_with_responses(
            registry=registry,
            provider=provider,
            tools=[tools.create_search_issues_tool()],
            messages=[{"role": "user", "content": "Any workspace bugs?"}],
            max_steps=5,
        )
        assert state["status"] == "completed"
        assert state["step"] == 2
        assert state["messages"][2]["role"] == "tool"
        assert state["messages"][2]["toolResult"].get("isError") is False
        second_request = provider.calls[1]["input"]
        assert any(i.get("type") == "function_call_output" for i in second_request)
