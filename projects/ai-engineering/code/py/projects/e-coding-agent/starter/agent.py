"""Project E Starter: Mini Coding Agent (Python track).

Build the loop around the shared process sandbox and a recorded model seam:
real test -> model patch -> write patch -> real test. ``success`` must come from
the test process exit code, never from matching patch text.
"""

from __future__ import annotations

from collections.abc import Awaitable
from typing import Any, Literal, Protocol, TypedDict

from shared.agents import AgentMessage


class ModelProvider(Protocol):
    def generate_next(
        self, _history: list[AgentMessage]
    ) -> AgentMessage | Awaitable[AgentMessage]: ...


class ApprovalRequest(TypedDict):
    action: str
    risk: Literal["LOW", "MEDIUM", "HIGH"]
    reason: str


ApprovalHandler = Any


class SolveResult(TypedDict):
    success: bool
    tests_passed: bool
    patch: str | None
    test_output: str
    model_input: str


DEFAULT_TEST_COMMAND = ["python3", "-B", "-m", "unittest", "discover", "-s", "tests"]


def extract_patch(_reply: str) -> str | None:
    # TODO: return the first fenced code block from the recorded model reply.
    return None


class MiniCodingAgent:
    def __init__(
        self,
        sandbox: Any,
        provider: ModelProvider,
        allowed_packages: list[str] | None = None,
        on_approval: ApprovalHandler | None = None,
    ) -> None:
        self.sandbox = sandbox
        self.provider = provider
        self.allowed_packages = set(allowed_packages or [])
        self.on_approval = on_approval
        self.audit_trail: list[str] = []

    async def request_approval(
        self, _action: str, _risk: str, _reason: str
    ) -> bool:
        return False

    def read_repo(self) -> list[str]:
        return []

    def read_file(self, _path: str) -> str:
        return ""

    def write_file(self, _path: str, _content: str) -> None:
        pass

    async def delete_file(self, _path: str) -> bool:
        return False

    async def install_package(self, _pkg: str) -> bool:
        return False

    async def run_tests(self, _command: list[str] | None = None) -> dict[str, Any]:
        return {"exit_code": 1, "stdout": "", "stderr": ""}

    async def push_remote(self) -> bool:
        return False

    async def solve_bug(
        self, _target_file: str, _test_command: list[str] | None = None
    ) -> SolveResult:
        return {
            "success": False,
            "tests_passed": False,
            "patch": None,
            "test_output": "",
            "model_input": "",
        }


def recorded_provider(_reply: str) -> ModelProvider:
    return MockishProvider()


class MockishProvider:
    def generate_next(self, _history: list[AgentMessage]) -> AgentMessage:
        return {"role": "assistant", "content": ""}
