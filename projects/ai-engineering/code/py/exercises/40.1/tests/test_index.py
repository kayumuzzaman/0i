"""Tests for Exercise 40.1: OAuth Scoped Token Exchange."""

import pytest

from bookrun.target import load

ex = load("index")


def test_exchanges_credentials_for_token_and_validates_scope() -> None:
    oauth = ex.OAuthTokenExchange()
    oauth.register_client(
        "app-slack", "secret-slack-123", ["tools:read", "tools:post"]
    )

    now = 50000
    token_data = oauth.exchange_token(
        "app-slack", "secret-slack-123", "tools:read", 3600, now
    )
    assert token_data["expiresIn"] == 3600

    # Valid check
    valid = oauth.validate_token(token_data["accessToken"], "tools:read", now + 100)
    assert valid["valid"] is True
    assert valid["clientId"] == "app-slack"

    # Lacks scope
    lacks = oauth.validate_token(token_data["accessToken"], "tools:admin", now + 100)
    assert lacks["valid"] is False
    assert "Insufficient scope" in lacks["error"]

    # Expired
    expired = oauth.validate_token(token_data["accessToken"], "tools:read", now + 4000)
    assert expired["valid"] is False
    assert "Token expired" in expired["error"]

    # A token that was never issued
    assert oauth.validate_token("mcp_oauth_guess", "tools:read", now)["valid"] is False


def test_issues_random_tokens_and_stores_only_their_hash() -> None:
    oauth = ex.OAuthTokenExchange()
    oauth.register_client("app-slack", "secret-slack-123", ["tools:read"])

    def issue() -> str:
        return oauth.exchange_token(
            "app-slack", "secret-slack-123", "tools:read", 60, 1
        )["accessToken"]

    # Same client, same scope, same second: still two different tokens.
    first, second = issue(), issue()
    assert first != second
    # 32 bytes are 43 characters of base64url.
    assert len(first) >= 43

    assert first not in f"{vars(oauth)}"
    assert oauth.validate_token(first, "tools:read", 2)["valid"] is True
    assert oauth.validate_token(second, "tools:read", 2)["valid"] is True


def test_refuses_an_unknown_client_a_wrong_secret_and_a_wider_scope() -> None:
    oauth = ex.OAuthTokenExchange()
    oauth.register_client("reader", "reader-secret", ["tools:read"])
    with pytest.raises(Exception, match="."):  # any refusal with a message
        oauth.exchange_token("nobody", "reader-secret", "tools:read", 60, 1)
    with pytest.raises(Exception, match="."):  # any refusal with a message
        oauth.exchange_token("reader", "wrong-secret", "tools:read", 60, 1)
    # A subset, not an overlap: one allowed scope does not carry the other.
    with pytest.raises(Exception, match="."):  # any refusal with a message
        both = "tools:read tools:execute"
        oauth.exchange_token("reader", "reader-secret", both, 60, 1)
    issued = oauth.exchange_token("reader", "reader-secret", "tools:read", 60, 1)
    assert oauth.validate_token(issued["accessToken"], "tools:read", 2)["valid"]
