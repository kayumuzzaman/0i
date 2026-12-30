"""Tests for Exercise 38.2: JWT Auth & Team Tenant Isolation Filter."""

from bookrun.target import load

ex = load("index")


def test_signs_and_validates_jwt_claims_matching_team_id() -> None:
    secret = "test-jwt-secret-key-42"
    now = 100000

    filter_obj = ex.JwtTenantFilter(secret)
    token = filter_obj.sign_claims(
        {
            "userId": "u-dev-1",
            "teamId": "security",
            "roles": ["auditor"],
            "accessGroups": ["soc", "compliance"],
            "exp": now + 3600,
        }
    )

    res = filter_obj.decode_and_validate(token, "security", now + 100)
    assert res["valid"] is True
    assert res["user"]["userId"] == "u-dev-1"

    # Reject cross-tenant access attempt
    tenant_mismatch = filter_obj.decode_and_validate(token, "finance", now + 100)
    assert tenant_mismatch["valid"] is False
    assert "Tenant mismatch" in tenant_mismatch["error"]

    # Reject expired
    expired = filter_obj.decode_and_validate(token, "security", now + 4000)
    assert expired["valid"] is False
    assert "Token expired" in expired["error"]

    # A token that never says when it ends is refused too.
    for exp in ({}, {"exp": 0}, {"exp": None}, {"exp": "never"}):
        endless = filter_obj.sign_claims({"userId": "u-dev-1", "teamId": "security", **exp})
        assert filter_obj.decode_and_validate(endless, "security", now)["valid"] is False, exp


def test_builds_parameterized_sql_predicate() -> None:
    secret = "test-jwt-secret-key-42"
    filter_obj = ex.JwtTenantFilter(secret)
    predicate = filter_obj.build_sql_predicate(
        {
            "userId": "u-1",
            "teamId": "platform",
            "roles": ["eng"],
            "accessGroups": ["infra", "sre"],
            "exp": 100000,
        }
    )

    assert predicate["whereClause"] == "tenant_id = ? AND access_groups && ?"
    assert predicate["params"][0] == "platform"
    assert predicate["params"][1] == ["infra", "sre"]


def test_rejects_a_token_whose_header_names_another_algorithm() -> None:
    import base64
    import hashlib
    import hmac
    import json

    secret = "test-jwt-secret-key-42"
    filter_obj = ex.JwtTenantFilter(secret)

    def b64(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).decode().rstrip("=")

    payload = b64(json.dumps({"userId": "u", "teamId": "t", "exp": 10**10}).encode())
    # A correct HMAC, but the header claims "none": the header is not to be trusted.
    header = b64(json.dumps({"alg": "none", "typ": "JWT"}).encode())
    mac = hmac.new(secret.encode(), f"{header}.{payload}".encode(), hashlib.sha256)
    res = filter_obj.decode_and_validate(
        f"{header}.{payload}.{b64(mac.digest())}", "t", 0
    )
    assert res["valid"] is False
    assert (
        filter_obj.decode_and_validate(f"{header}.{payload}.", "t", 0)["valid"] is False
    )
