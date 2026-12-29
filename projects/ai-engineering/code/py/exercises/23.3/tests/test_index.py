"""Tests for Exercise 23.3: Domain Allowlist Validator."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_permits_allowed_domains_and_subdomains() -> None:
    allowed = ["kestrel.internal", "docs.github.com"]
    assert ex.is_allowed_url("https://kestrel.internal/dashboard", allowed) is True
    assert ex.is_allowed_url("https://api.kestrel.internal/v1/health", allowed) is True
    assert ex.is_allowed_url("https://docs.github.com/en/actions", allowed) is True


def test_rejects_unauthorized_domains_and_invalid_urls() -> None:
    allowed = ["kestrel.internal", "docs.github.com"]
    assert ex.is_allowed_url("https://attacker.evil.com/phish", allowed) is False
    assert ex.is_allowed_url("https://admin:secret@kestrel.internal/leak", allowed) is False
    assert ex.is_allowed_url("javascript:alert(1)", allowed) is False
    assert ex.is_allowed_url("not-a-valid-url", allowed) is False


def test_rejects_plain_http_even_on_an_allowed_domain() -> None:
    assert ex.is_allowed_url("http://kestrel.internal/login", ["kestrel.internal"]) is False


def test_rejects_a_host_that_a_browser_would_read_in_another_way() -> None:
    # A browser reads "\\" as "/", so it opens the first of these at evil.example.
    for url in (
        "https://evil.example\\.kestrel.internal/x",
        "https://evil.example\t.kestrel.internal/x",
        "https://evil.example%2f.kestrel.internal/x",
        "https://evil.example;.kestrel.internal/x",
        "https:///kestrel.internal/x",
    ):
        assert ex.is_allowed_url(url, ["kestrel.internal"]) is False, url
