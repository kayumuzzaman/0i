"""Exercise 40.1 Solution: OAuth Scoped Token Exchange & Validation."""

import hashlib
import time
from typing import Any


class OAuthTokenExchange:
    def __init__(self) -> None:
        self._clients: dict[str, dict[str, Any]] = {}
        self._tokens: dict[str, dict[str, Any]] = {}

    def register_client(
        self, client_id: str, client_secret: str, allowed_scopes: list[str]
    ) -> None:
        sec_hash = hashlib.sha256(client_secret.encode("utf-8")).hexdigest()
        self._clients[client_id] = {
            "clientId": client_id,
            "secretHash": sec_hash,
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

        sec_hash = hashlib.sha256(client_secret.encode("utf-8")).hexdigest()
        if sec_hash != client["secretHash"]:
            raise ValueError("Invalid client secret")

        req_scopes = requested_scope.split()
        if not all(s in client["allowedScopes"] for s in req_scopes):
            raise PermissionError("Forbidden: requested scope exceeds allowed scopes")

        h = hashlib.sha256(
            f"{client_id}:{now_seconds}:{requested_scope}".encode()
        ).hexdigest()[:16]
        token = f"mcp_oauth_{client_id}_{h}"

        self._tokens[token] = {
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

        record = self._tokens.get(token)
        if not record:
            return {"valid": False, "error": "Invalid token"}
        if now_seconds >= record["expiresAt"]:
            return {"valid": False, "error": "Token expired"}
        if required_scope not in record["scopes"]:
            return {"valid": False, "error": "Insufficient scope"}

        return {"valid": True, "clientId": record["clientId"]}
