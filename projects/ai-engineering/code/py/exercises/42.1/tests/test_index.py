"""Tests for Exercise 42.1: PII Token Scrubber."""

from bookrun.target import load

ex = load("index")


def test_scrubs_phone_and_ssn() -> None:
    scrubber = ex.PiiTokenScrubber()
    raw = "Call 555-234-5678 or (800) 555-0199 for account with SSN 000-12-3456."
    scrubbed = scrubber.scrub(raw)

    assert "<REDACTED_PHONE>" in scrubbed
    assert "<REDACTED_SSN>" in scrubbed
    assert "555-234-5678" not in scrubbed
    assert "000-12-3456" not in scrubbed


def test_leaves_the_rest_of_the_text_alone() -> None:
    scrubber = ex.PiiTokenScrubber()
    raw = "Order 123456789012 shipped; SSN 000-12-3456, call 555.234.5678."
    assert scrubber.scrub(raw) == (
        "Order 123456789012 shipped; SSN <REDACTED_SSN>, call <REDACTED_PHONE>."
    )
