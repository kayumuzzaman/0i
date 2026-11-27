"""Tests for Exercise 40.1: OAuth Scoped Token Exchange."""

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
    assert "mcp_oauth_app-slack" in token_data["accessToken"]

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
