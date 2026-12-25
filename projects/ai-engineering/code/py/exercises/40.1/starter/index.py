"""Exercise 40.1 Starter: OAuth Scoped Token Exchange & Validation."""

from typing import Any


class OAuthTokenExchange:
    def register_client(
        self, client_id: str, client_secret: str, allowed_scopes: list[str]
    ) -> None:
        # TODO: Register client
        pass

    def exchange_token(
        self,
        client_id: str,
        client_secret: str,
        requested_scope: str,
        ttl_seconds: int = 3600,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        # TODO: Check the secret and the scopes, then issue a token made of 32
        # random bytes (secrets.token_urlsafe). Store only its SHA-256 hash.
        return {"accessToken": "", "expiresIn": 0, "scope": ""}

    def validate_token(
        self,
        token: str,
        required_scope: str,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        # TODO: Look the token up by its hash, then check expiry and scope
        return {"valid": False, "error": "Not implemented"}
