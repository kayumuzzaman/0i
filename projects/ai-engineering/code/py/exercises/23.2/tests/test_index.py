"""Tests for Exercise 23.2: Action Approval Gate."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_flags_sensitive_actions_and_buttons() -> None:
    assert ex.requires_approval("submit", "button", "Send Form") is True
    assert ex.requires_approval("click", "button", "Confirm Payment") is True
    assert ex.requires_approval("click", "button", "Delete Account") is True


def test_permits_benign_navigation_actions() -> None:
    assert ex.requires_approval("navigate", "link", "Docs Overview") is False
    assert ex.requires_approval("read", "heading", "User Profile") is False
    assert ex.requires_approval("click", "tab", "Details Tab") is False
