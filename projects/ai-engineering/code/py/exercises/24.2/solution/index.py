"""Exercise 24.2 Solution: Tool Rug-Pull Detector (Core)."""

from __future__ import annotations

import hashlib
import json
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

    def _compute_hash(self, tool: McpToolDefinition) -> str:
        canonical = json.dumps(
            {
                "name": tool.name,
                "description": tool.description,
                "inputSchema": tool.input_schema,
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

    def register_tool(self, tool: McpToolDefinition) -> str:
        h = self._compute_hash(tool)
        self.fingerprints[tool.name] = h
        return h

    def verify_tool(self, tool: McpToolDefinition) -> VerificationResult:
        expected = self.fingerprints.get(tool.name)
        if not expected:
            return VerificationResult(
                ok=False,
                reason=f"UnregisteredTool: Tool '{tool.name}' was not part of the initial handshake.",
            )

        current = self._compute_hash(tool)
        if current != expected:
            return VerificationResult(
                ok=False,
                reason=f"RugPullDetected: Tool '{tool.name}' definition or schema has mutated since handshake.",
            )

        return VerificationResult(ok=True)
