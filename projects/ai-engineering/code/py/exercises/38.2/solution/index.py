"""Exercise 38.2 Solution: JWT Auth & Team Tenant Isolation Filter."""

import base64
import hashlib
import hmac
import json
import time
from typing import Any, cast


class JwtTenantFilter:
    def __init__(self, secret_key: str) -> None:
        self.secret_key = secret_key.encode("utf-8")

    @staticmethod
    def _b64url_encode(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).decode("utf-8").rstrip("=")

    @staticmethod
    def _b64url_decode(data: str) -> bytes:
        rem = len(data) % 4
        if rem > 0:
            data += "=" * (4 - rem)
        return base64.urlsafe_b64decode(data)

    def sign_claims(self, claims: dict[str, Any]) -> str:
        header = self._b64url_encode(
            json.dumps({"alg": "HS256", "typ": "JWT"}).encode()
        )
        payload = self._b64url_encode(json.dumps(claims).encode())
        sig = self._b64url_encode(
            hmac.new(
                self.secret_key, f"{header}.{payload}".encode(), hashlib.sha256
            ).digest()
        )
        return f"{header}.{payload}.{sig}"

    def decode_and_validate(
        self,
        token: str,
        required_team_id: str | None = None,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        if now_seconds is None:
            now_seconds = int(time.time())

        parts = token.split(".")
        if len(parts) != 3:
            return {"valid": False, "error": "Malformed JWT token"}

        header, payload, sig = parts
        expected_sig = self._b64url_encode(
            hmac.new(
                self.secret_key, f"{header}.{payload}".encode(), hashlib.sha256
            ).digest()
        )
        # Compare in constant time, so the time taken says nothing about the right bytes.
        if not hmac.compare_digest(sig.encode(), expected_sig.encode()):
            return {"valid": False, "error": "Invalid signature"}
        # Trust only the algorithm this service signs with: never "none", never another.
        try:
            head = json.loads(self._b64url_decode(header).decode("utf-8"))
        except ValueError:
            return {"valid": False, "error": "Malformed JWT token"}
        alg = cast(dict[str, Any], head).get("alg") if isinstance(head, dict) else None
        if alg != "HS256":
            return {"valid": False, "error": "Unexpected algorithm"}

        try:
            claims = json.loads(self._b64url_decode(payload).decode("utf-8"))
            # A token that does not say when it ends would work for ever, so it is refused.
            exp = claims.get("exp")
            if not isinstance(exp, int | float) or now_seconds >= exp:
                return {"valid": False, "error": "Token expired"}
            if required_team_id and claims.get("teamId") != required_team_id:
                return {
                    "valid": False,
                    "error": f"Tenant mismatch: expected {required_team_id}, got {claims.get('teamId')}",
                }
            return {"valid": True, "user": claims}
        except (ValueError, AttributeError):
            return {"valid": False, "error": "Invalid JSON payload"}

    def build_sql_predicate(self, user: dict[str, Any]) -> dict[str, Any]:
        return {
            "whereClause": "tenant_id = ? AND access_groups && ?",
            "params": [user["teamId"], user["accessGroups"]],
        }
