"""Tests for Exercise 23.1: A11y Tree Finder."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_finds_element_matching_role_and_name() -> None:
    elements = [
        {"id": "e1", "role": "heading", "name": "Billing Dashboard"},
        {"id": "e2", "role": "button", "name": "Download Invoice PDF"},
        {"id": "e3", "role": "textbox", "name": "Cardholder Name"},
    ]

    el = ex.find_accessible_element(elements, "button", "Invoice")
    assert el is not None
    assert el["id"] == "e2"


def test_returns_none_when_no_match() -> None:
    elements = [
        {"id": "e1", "role": "heading", "name": "Billing Dashboard"},
        {"id": "e2", "role": "button", "name": "Download Invoice PDF"},
        {"id": "e3", "role": "textbox", "name": "Cardholder Name"},
    ]

    assert ex.find_accessible_element(elements, "textbox", "Nonexistent") is None
    assert ex.find_accessible_element(elements, "link", "Billing Dashboard") is None
