"""Tests for Exercise 33.1: PII Masking Filter."""

from bookrun.target import load

ex = load("index")


def test_replaces_sensitive_tokens() -> None:
    masker = ex.PiiMasker()
    raw = (
        "Reach Alice at alice@corp.com or 555-234-5678. "
        "Admin token: sk-live-abcdef1234567890."
    )
    masked = masker.mask(raw)

    assert "<REDACTED_EMAIL>" in masked
    assert "<REDACTED_PHONE>" in masked
    assert "<REDACTED_API_KEY>" in masked
    assert "alice@corp.com" not in masked
    assert "555-234-5678" not in masked


def test_masks_both_kinds_of_github_token() -> None:
    masker = ex.PiiMasker()
    for token in ["ghp_" + "a1" * 18, "github_pat_" + "A1" * 11 + "_" + "b2" * 29]:
        assert masker.mask(f"Token {token} leaked.") == "Token <REDACTED_API_KEY> leaked."
