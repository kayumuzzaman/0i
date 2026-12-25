"""Chapter 39 Example: Lore ReAct Agent & Idempotent Actions.

Demonstrates tool calls, dry runs, an approval gate and an idempotency store.

A tool with requires_approval runs only after approve() was called for the same
tool and the same arguments, and one approval allows one run. Lab 39 adds what a
service needs: call ids, a rejection, and a claim on the key before the action.
"""

import json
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
        # A dry run needs no approval, so with is_dry_run it must change nothing.
        self.execute = execute


def payload_of(tool_name: str, args: dict[str, Any]) -> str:
    """The tool and its arguments as one string; the order of the keys is ignored."""
    return json.dumps([tool_name, args], sort_keys=True)


class LoreAgent:
    def __init__(self) -> None:
        self._tools: dict[str, ToolDefinition] = {}
        self._approvals: set[str] = set()
        self._idempotency_store: dict[str, dict[str, str]] = {}

    def register_tool(self, tool: ToolDefinition) -> None:
        self._tools[tool.name] = tool

    def approve(self, tool_name: str, args: dict[str, Any]) -> None:
        """For the operator's side of the service. Never offer it to the model as a tool."""
        self._approvals.add(payload_of(tool_name, args))

    def execute_action(
        self,
        tool_name: str,
        args: dict[str, Any],
        idempotency_key: str | None = None,
        dry_run: bool = False,
    ) -> dict[str, Any]:
        """``executed`` is False for a dry run and for a refused call."""
        tool = self._tools.get(tool_name)
        if not tool:
            raise KeyError(f"Tool not found: {tool_name}")
        if dry_run:
            preview = tool.execute(args, True)
            return {"executed": False, "result": preview, "fromCache": False}

        payload = payload_of(tool_name, args)
        stored = self._idempotency_store.get(idempotency_key) if idempotency_key else None
        if stored:
            if stored["payload"] != payload:
                raise ValueError("Idempotency key was used with a different payload")
            return {"executed": True, "result": stored["result"], "fromCache": True}

        if tool.requires_approval:
            if payload not in self._approvals:
                refusal = f"[REFUSED] {tool_name} needs an operator's approval for these arguments"
                return {"executed": False, "result": refusal, "fromCache": False}
            self._approvals.remove(payload)  # one approval allows one run

        result = tool.execute(args, False)
        if idempotency_key:
            self._idempotency_store[idempotency_key] = {"payload": payload, "result": result}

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

    # Step 3: The real call is refused, because nobody has approved it
    print("[Step 3] Thought: The dry run looks right. Restarting now.")
    key = "req_restart_auth_20261123"
    step3 = agent.execute_action(
        "restart_service", {"deployment": "auth-deployment"}, key, False
    )
    print(
        f"         Action: restart_service(deployment='auth-deployment', key='{key}')"
    )
    print(
        f"         Observation: {step3['result']} (Executed: {'true' if step3['executed'] else 'false'})\n"
    )

    # Step 4: The operator approves this exact call, and the agent runs it
    print("[Step 4] Thought: Operator approved the call. Running it.")
    agent.approve("restart_service", {"deployment": "auth-deployment"})
    step4 = agent.execute_action(
        "restart_service", {"deployment": "auth-deployment"}, key, False
    )
    print(
        f"         Action: restart_service(deployment='auth-deployment', key='{key}')"
    )
    print(
        f"         Observation: {step4['result']} (Cached: {'true' if step4['fromCache'] else 'false'})\n"
    )

    # Step 5: Retried request with same idempotency key
    print("[Step 5] Thought: Network glitch triggered client retry with same key.")
    step5 = agent.execute_action(
        "restart_service", {"deployment": "auth-deployment"}, key, False
    )
    print(
        f"         Action: restart_service(deployment='auth-deployment', key='{key}')"
    )
    print(
        f"         Observation: {step5['result']} (Cached: {'true' if step5['fromCache'] else 'false'})\n"
    )

    print(
        f"Status: Turn completed. Side-effect executed exactly {server_restart_counter} time."
    )


if __name__ == "__main__":
    run_demo()
