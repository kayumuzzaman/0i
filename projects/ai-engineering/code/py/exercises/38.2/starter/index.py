"""Exercise 38.2 Starter: JWT Auth & Team Tenant Isolation Filter."""

from typing import Any


class JwtTenantFilter:
    def __init__(self, secret_key: str) -> None:
        self.secret_key = secret_key

    def sign_claims(self, claims: dict[str, Any]) -> str:
        return ""

    def decode_and_validate(
        self,
        token: str,
        required_team_id: str | None = None,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        # TODO: Verify signature, exp, and optional required_team_id
        return {"valid": False, "error": "Not implemented"}

    def build_sql_predicate(self, user: dict[str, Any]) -> dict[str, Any]:
        # TODO: Build secure parameterized SQL predicate
        return {"whereClause": "", "params": []}
