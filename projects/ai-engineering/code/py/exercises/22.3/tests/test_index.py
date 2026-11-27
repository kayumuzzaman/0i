"""Tests for Exercise 22.3: Ephemeral Credential Manager."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_ephemeral_credential_manager_valid_select():
    manager = ex.EphemeralCredentialManager()
    token = manager.issue_token(
        ex.CredentialScope(
            role="read_only",
            allowed_tables=["incidents", "telemetry"],
            expires_at_ms=1000,
        )
    )

    res = manager.validate_query(token, "SELECT * FROM incidents", 500)
    assert res.allowed is True


def test_ephemeral_credential_manager_denies_table():
    manager = ex.EphemeralCredentialManager()
    token = manager.issue_token(
        ex.CredentialScope(
            role="read_only",
            allowed_tables=["incidents"],
            expires_at_ms=1000,
        )
    )

    res = manager.validate_query(token, "SELECT * FROM users_credentials", 500)
    assert res.allowed is False
    assert "denied by token scope" in (res.reason or "")


def test_ephemeral_credential_manager_denies_writes():
    manager = ex.EphemeralCredentialManager()
    token = manager.issue_token(
        ex.CredentialScope(
            role="read_only",
            allowed_tables=["incidents"],
            expires_at_ms=1000,
        )
    )

    res = manager.validate_query(token, "DELETE FROM incidents WHERE id = 1", 500)
    assert res.allowed is False
    assert "permits only SELECT" in (res.reason or "")


def test_ephemeral_credential_manager_denies_expired():
    manager = ex.EphemeralCredentialManager()
    token = manager.issue_token(
        ex.CredentialScope(
            role="read_only",
            allowed_tables=["incidents"],
            expires_at_ms=1000,
        )
    )

    res = manager.validate_query(token, "SELECT * FROM incidents", 1001)
    assert res.allowed is False
    assert res.reason == "Token expired"
