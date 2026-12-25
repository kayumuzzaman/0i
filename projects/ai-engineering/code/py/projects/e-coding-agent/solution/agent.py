"""Project E Solution: Mini coding agent (Python track).

The patch is produced by a recorded model response injected through the shared
``MockAgentProvider`` seam — no live call and no gold answer in the model input.
Verification is a real test runner started inside the shared OS-process sandbox:
``success`` is the test process's exit code, never a string match against the
patch. A container/cloud backend is the upgrade for a stronger isolation
boundary than this process sandbox.
"""

from __future__ import annotations

import re
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any, Literal, Protocol, TypedDict, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.agents import AgentMessage, MockAgentProvider


class ModelProvider(Protocol):
    """A recorded provider seam; only ``generate_next`` is used by the agent."""

    def generate_next(
        self, _history: list[AgentMessage]
    ) -> AgentMessage | Awaitable[AgentMessage]: ...


class ApprovalRequest(TypedDict):
    action: str
    risk: Literal["LOW", "MEDIUM", "HIGH"]
    reason: str


ApprovalHandler = Callable[[ApprovalRequest], bool | Awaitable[bool]]


class SolveResult(TypedDict):
    success: bool
    tests_passed: bool
    patch: str | None
    test_output: str
    model_input: str


DEFAULT_TEST_COMMAND = ["python3", "-B", "-m", "unittest", "discover", "-s", "tests"]

_FENCED = re.compile(r"```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```")


def extract_patch(reply: str) -> str | None:
    """Take the first fenced code block from a recorded model reply."""
    match = _FENCED.search(reply)
    return f"{match.group(1)}\n" if match and match.group(1) else None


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
        self.allowed_packages = set(
            # Not "or": an empty list means that every package is forbidden.
            ["vitest", "typescript", "zod", "pytest", "ruff"]
            if allowed_packages is None
            else allowed_packages
        )
        self.on_approval = on_approval
        self.audit_trail: list[str] = []

    def _log(self, msg: str) -> None:
        self.audit_trail.append(msg)

    async def request_approval(
        self, action: str, risk: Literal["LOW", "MEDIUM", "HIGH"], reason: str
    ) -> bool:
        self._log(f'[ApprovalGate] Requesting approval for "{action}" ({risk}) - {reason}')
        if not self.on_approval:
            self._log("[ApprovalGate] No handler -> default REJECT")
            return False
        verdict = self.on_approval({"action": action, "risk": risk, "reason": reason})
        approved = bool(await cast(Awaitable[bool], verdict)) if hasattr(verdict, "__await__") else bool(verdict)
        self._log(f'[ApprovalGate] Operator verdict: {"APPROVED" if approved else "REJECTED"}')
        return approved

    def read_repo(self) -> list[str]:
        files = self.sandbox.list_files()
        self._log(f"[CodingAgent] Discovered {len(files)} repo files")
        return files

    def read_file(self, path: str) -> str:
        self._log(f"[CodingAgent] Reading {path}")
        return self.sandbox.read_file(path)

    def write_file(self, path: str, content: str) -> None:
        self._log(f"[CodingAgent] Writing {path} ({len(content)} bytes)")
        self.sandbox.write_file(path, content)

    async def delete_file(self, path: str) -> bool:
        approved = await self.request_approval(
            f"delete_file: {path}", "HIGH", "Permanent file deletion cannot be undone"
        )
        if not approved:
            return False
        self.sandbox.delete_file(path)
        self._log(f"[CodingAgent] Deleted {path}")
        return True

    async def install_package(self, pkg: str) -> bool:
        if pkg not in self.allowed_packages:
            self._log(f'[CodingAgent] REJECTED {pkg}: not on allowlist')
            raise ValueError(f'Package "{pkg}" violates dependency allowlist')
        approved = await self.request_approval(
            f"install_package: {pkg}", "MEDIUM", "Installing an external dependency"
        )
        if not approved:
            return False
        self._log(f"[CodingAgent] Installed {pkg}")
        return True

    async def run_tests(self, command: list[str] | None = None) -> dict[str, Any]:
        self._log("[CodingAgent] Starting real test runner in sandbox")
        result = self.sandbox.run(command or DEFAULT_TEST_COMMAND)
        self._log(f"[CodingAgent] Test result: exit_code={result.exit_code}")
        return {
            "exit_code": result.exit_code,
            "stdout": result.stdout,
            "stderr": result.stderr,
        }

    async def push_remote(self) -> bool:
        return await self.request_approval(
            "git push origin main", "HIGH", "Remote branch modification affects CI"
        )

    async def solve_bug(self, target_file: str, test_command: list[str] | None = None) -> SolveResult:
        initial = await self.run_tests(test_command)
        model_input = "\n\n".join(
            [
                "Fix the failing test by replacing the target file with your patch.",
                f"Target file: {target_file}",
                f"Current source:\n{self.read_file(target_file)}",
                f"Test output:\n{initial['stdout']}{initial['stderr']}",
            ]
        )
        raw_reply = self.provider.generate_next(
            [{"role": "user", "content": model_input}]
        )
        reply: AgentMessage = (
            await cast(Awaitable[AgentMessage], raw_reply)
            if hasattr(raw_reply, "__await__")
            else cast(AgentMessage, raw_reply)
        )
        patch = extract_patch(reply.get("content", ""))
        if patch is None:
            return {
                "success": False,
                "tests_passed": False,
                "patch": None,
                "test_output": f"{initial['stdout']}{initial['stderr']}\nNo patch in model reply",
                "model_input": model_input,
            }

        self.write_file(target_file, patch)
        final = await self.run_tests(test_command)
        passed = final["exit_code"] == 0
        return {
            "success": passed,
            "tests_passed": passed,
            "patch": patch,
            "test_output": f"{final['stdout']}{final['stderr']}",
            "model_input": model_input,
        }


def recorded_provider(reply: str) -> ModelProvider:
    """Convenience factory for a recorded, offline provider."""
    return MockAgentProvider([{"role": "assistant", "content": reply}])
