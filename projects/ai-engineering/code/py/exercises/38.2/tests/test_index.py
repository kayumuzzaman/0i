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
