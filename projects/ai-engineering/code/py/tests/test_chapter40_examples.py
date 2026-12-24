"""Tests for Chapter 40 examples (Lore MCP & Ambient Services)."""

import runpy
import subprocess
import sys
from pathlib import Path


def test_chapter40_example_output_matches_recorded_txt() -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    py_script = repo_root / "code" / "py" / "examples" / "40" / "lore_mcp.py"
    expected_txt = repo_root / "code" / "py" / "examples" / "40" / "lore_mcp.txt"

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_missing_scope_is_http_403_and_the_digest_is_weekly() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "40" / "lore_mcp.py"
    example = runpy.run_path(str(script))
    service = example["LoreMcpService"]()
    ran: list[str] = []

    def execute(_args: object) -> str:
        ran.append("x")
        return "cordoned"

    service.register_tool(
        example["McpTool"](
            name="cordon_node",
            description="Cordon a node",
            required_scope="tools:admin",
            execute=execute,
        )
    )
    request = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "cordon_node"}}
    res = service.handle_json_rpc(request, service.issue_token("c", ["tools:read"]))
    assert res["status"] == 403
    assert res["wwwAuthenticate"] == 'Bearer error="insufficient_scope", scope="tools:admin"'
    assert "body" not in res
    assert ran == []
    assert service.handle_json_rpc(request)["status"] == 401
    assert "Weekly Digest" in service.trigger_ambient_digest("infra", 15, "k")["summary"]
