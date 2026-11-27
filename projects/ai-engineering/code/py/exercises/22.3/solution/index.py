"""Exercise 22.3 Solution: Scoped Ephemeral Credential Generator & Validator (Stretch)."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Literal

Role = Literal["read_only", "read_write"]


@dataclass
class CredentialScope:
    role: Role
    allowed_tables: list[str]
    expires_at_ms: int


@dataclass
class QueryValidationResult:
    allowed: bool
    reason: str | None = None


class EphemeralCredentialManager:
    def __init__(self) -> None:
        self.tokens: dict[str, CredentialScope] = {}
        self._next_id = 1

    def issue_token(self, scope: CredentialScope) -> str:
        token = f"eph_tok_{self._next_id}_{int(time.time() * 1000)}"
        self._next_id += 1
        self.tokens[token] = scope
        return token

    def validate_query(self, token: str, query: str, now_ms: int) -> QueryValidationResult:
        scope = self.tokens.get(token)
        if not scope:
            return QueryValidationResult(allowed=False, reason="Invalid token")

        if now_ms >= scope.expires_at_ms:
            return QueryValidationResult(allowed=False, reason="Token expired")

        trimmed = query.strip()
        upper = trimmed.upper()

        if scope.role == "read_only" and not upper.startswith("SELECT"):
            return QueryValidationResult(allowed=False, reason="Read-only role permits only SELECT statements")

        matches = re.finditer(r"\b(?:FROM|INTO|UPDATE|JOIN)\s+([A-Za-z0-9_]+)", trimmed, re.IGNORECASE)
        allowed_lower = [t.lower() for t in scope.allowed_tables]
        for m in matches:
            accessed_table = m.group(1).lower()
            if accessed_table not in allowed_lower:
                return QueryValidationResult(allowed=False, reason=f"Access to table '{accessed_table}' denied by token scope")

        return QueryValidationResult(allowed=True)
