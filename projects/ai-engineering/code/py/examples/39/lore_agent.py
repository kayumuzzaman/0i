"""Chapter 39 Example: Lore ReAct Agent & Idempotent Actions.

Demonstrates tool execution loop, human approval gating, dry runs, and idempotency store.
"""

from collections.abc import Callable
from typing import Any


class ToolDefinition:
    def __init__(
        self,
        name: str,
        description: str,
        requires_approval: bool,
        execute: Callable[[dict[str, Any], bool], str],
    ) -> None:
        self.name = name
        self.description = description
        self.requires_approval = requires_approval
        self.execute = execute


class LoreAgent:
    def __init__(self) -> None:
        self._tools: dict[str, ToolDefinition] = {}
        self._idempotency_store: dict[str, str] = {}

    def register_tool(self, tool: ToolDefinition) -> None:
        self._tools[tool.name] = tool

    def execute_action(
        self,
        tool_name: str,
        args: dict[str, Any],
        idempotency_key: str | None = None,
        dry_run: bool = False,
    ) -> dict[str, Any]:
        if idempotency_key and idempotency_key in self._idempotency_store:
            return {
                "executed": True,
                "result": self._idempotency_store[idempotency_key],
                "fromCache": True,
            }

        tool = self._tools.get(tool_name)
        if not tool:
            raise KeyError(f"Tool not found: {tool_name}")

        result = tool.execute(args, dry_run)
        if idempotency_key and not dry_run:
            self._idempotency_store[idempotency_key] = result

        return {"executed": True, "result": result, "fromCache": False}


def run_demo() -> None:
    agent = LoreAgent()
    server_restart_counter = 0

    def query_metrics(args: dict[str, Any], _dry_run: bool) -> str:
        return f"P99 latency for {args.get('service')} is 1450ms (Threshold: 500ms)"

    def restart_service(args: dict[str, Any], dry_run: bool) -> str:
        nonlocal server_restart_counter
        if dry_run:
            return f"[DRY-RUN] Would restart pods in deployment '{args.get('deployment')}' (No mutation)"
        server_restart_counter += 1
        return f"[EXECUTED] Restarted deployment '{args.get('deployment')}' (Exec count: {server_restart_counter})"

    agent.register_tool(
        ToolDefinition(
            name="query_metrics",
            description="Query service latency metrics",
            requires_approval=False,
            execute=query_metrics,
        )
    )

    agent.register_tool(
        ToolDefinition(
            name="restart_service",
            description="Restart Kubernetes service pods",
            requires_approval=True,
            execute=restart_service,
        )
    )

    print("=== Lore Chapter 39: ReAct Agent & Idempotent Tool Execution ===")
    print("Turn Goal: Mitigate latency alert on 'auth-service'\n")

    # Step 1: Read tool
    print("[Step 1] Thought: Checking current metrics to diagnose issue.")
    step1 = agent.execute_action("query_metrics", {"service": "auth-service"})
    print("         Action: query_metrics(service='auth-service')")
    print(f"         Observation: {step1['result']}\n")

    # Step 2: Dry run
    print("[Step 2] Thought: Latency high. Simulating mitigation with dry run.")
    step2 = agent.execute_action(
        "restart_service", {"deployment": "auth-deployment"}, None, True
    )
    print("         Action: restart_service(deployment='auth-deployment', dryRun=true)")
    print(f"         Observation: {step2['result']}\n")

    # Step 3: Approved execution with idempotency key
    print("[Step 3] Thought: Operator approved execution. Running with idempotency key.")
    key = "req_restart_auth_20261123"
    step3 = agent.execute_action(
        "restart_service", {"deployment": "auth-deployment"}, key, False
    )
    print(
        f"         Action: restart_service(deployment='auth-deployment', key='{key}')"
    )
    print(
        f"         Observation: {step3['result']} (Cached: {'true' if step3['fromCache'] else 'false'})\n"
    )

    # Step 4: Retried request with same idempotency key
    print("[Step 4] Thought: Network glitch triggered client retry with same key.")
    step4 = agent.execute_action(
        "restart_service", {"deployment": "auth-deployment"}, key, False
    )
    print(
        f"         Action: restart_service(deployment='auth-deployment', key='{key}')"
    )
    print(
        f"         Observation: {step4['result']} (Cached: {'true' if step4['fromCache'] else 'false'})\n"
    )

    print(
        f"Status: Turn completed. Side-effect executed exactly {server_restart_counter} time."
    )


if __name__ == "__main__":
    run_demo()
