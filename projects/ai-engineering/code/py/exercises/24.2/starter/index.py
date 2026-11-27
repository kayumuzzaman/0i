"""Exercise 24.2: Tool Rug-Pull Detector (Core)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class McpToolDefinition:
    name: str
    description: str
    input_schema: dict[str, Any]


@dataclass
class VerificationResult:
    ok: bool
    reason: str | None = None


class ToolRugPullDetector:
    def __init__(self) -> None:
        self.fingerprints: dict[str, str] = {}

    def register_tool(self, tool: McpToolDefinition) -> str:
        # TODO: compute fingerprint and save
        return "hash_placeholder"

    def verify_tool(self, tool: McpToolDefinition) -> VerificationResult:
        # TODO: verify fingerprint matches
        return VerificationResult(ok=False, reason="Not implemented")
