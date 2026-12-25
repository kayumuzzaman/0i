"""Exercise 22.3: Scoped Ephemeral Credential Generator & Validator (Stretch)."""

from __future__ import annotations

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

    def issue_token(self, scope: CredentialScope) -> str:
        # TODO: make a token of 32 random bytes and save the scope under its SHA-256
        return "token_placeholder"

    def validate_query(self, token: str, query: str, now_ms: int) -> QueryValidationResult:
        # TODO: validate token existence, expiry, operation safety, and table permissions
        return QueryValidationResult(allowed=False, reason="Not implemented")
