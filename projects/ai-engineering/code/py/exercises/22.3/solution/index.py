"""Exercise 22.3 Solution: Scoped Ephemeral Credential Generator & Validator (Stretch)."""

from __future__ import annotations

import hashlib
import re
import secrets
from dataclasses import dataclass, replace
from typing import Literal

Role = Literal["read_only", "read_write"]


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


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
        # Keyed by the SHA-256 of the token: a leaked store holds no usable token.
        self.tokens: dict[str, CredentialScope] = {}

    def issue_token(self, scope: CredentialScope) -> str:
        # 32 random bytes. A counter and a clock can be guessed.
        token = f"eph_tok_{secrets.token_urlsafe(32)}"
        self.tokens[_sha256(token)] = replace(scope)
        return token

    def validate_query(self, token: str, query: str, now_ms: int) -> QueryValidationResult:
        scope = self.tokens.get(_sha256(token))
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
