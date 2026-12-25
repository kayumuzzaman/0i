"""Exercise 40.1 Solution: OAuth Scoped Token Exchange & Validation."""

import hashlib
import secrets
import time
from typing import Any


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class OAuthTokenExchange:
    def __init__(self) -> None:
        self._clients: dict[str, dict[str, Any]] = {}
        # Keyed by the SHA-256 of the token: a leaked store holds no usable token.
        self._tokens: dict[str, dict[str, Any]] = {}

    def register_client(
        self, client_id: str, client_secret: str, allowed_scopes: list[str]
    ) -> None:
        self._clients[client_id] = {
            "clientId": client_id,
            "secretHash": _sha256(client_secret),
            "allowedScopes": set(allowed_scopes),
        }

    def exchange_token(
        self,
        client_id: str,
        client_secret: str,
        requested_scope: str,
        ttl_seconds: int = 3600,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        if now_seconds is None:
            now_seconds = int(time.time())

        client = self._clients.get(client_id)
        if not client:
            raise KeyError("Client not found")

        if _sha256(client_secret) != client["secretHash"]:
            raise ValueError("Invalid client secret")

        req_scopes = requested_scope.split()
        if not all(s in client["allowedScopes"] for s in req_scopes):
            raise PermissionError("Forbidden: requested scope exceeds allowed scopes")

        # 32 random bytes. A hash of the client id and the time can be guessed.
        token = f"mcp_oauth_{secrets.token_urlsafe(32)}"
        self._tokens[_sha256(token)] = {
            "clientId": client_id,
            "scopes": set(req_scopes),
            "expiresAt": now_seconds + ttl_seconds,
        }
        return {
            "accessToken": token,
            "expiresIn": ttl_seconds,
            "scope": requested_scope,
        }

    def validate_token(
        self,
        token: str,
        required_scope: str,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        if now_seconds is None:
            now_seconds = int(time.time())

        record = self._tokens.get(_sha256(token))
        if not record:
            return {"valid": False, "error": "Invalid token"}
        if now_seconds >= record["expiresAt"]:
            return {"valid": False, "error": "Token expired"}
        if required_scope not in record["scopes"]:
            return {"valid": False, "error": "Insufficient scope"}

        return {"valid": True, "clientId": record["clientId"]}
