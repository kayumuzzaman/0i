"""Exercise 23.1 Starter: A11y Tree Finder."""

from __future__ import annotations

from typing import TypedDict


class A11yElement(TypedDict):
    id: str
    role: str
    name: str


def find_accessible_element(
    _tree: list[A11yElement],
    _role: str,
    _accessible_name: str,
) -> A11yElement | None:
    # TODO: Search accessibility tree by role and name
    return None
