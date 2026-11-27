"""Exercise 23.1 Solution: A11y Tree Finder."""

from __future__ import annotations

from typing import TypedDict


class A11yElement(TypedDict):
    id: str
    role: str
    name: str


def find_accessible_element(
    tree: list[A11yElement],
    role: str,
    accessible_name: str,
) -> A11yElement | None:
    target_name = accessible_name.lower()
    for el in tree:
        if el["role"] == role and target_name in el["name"].lower():
            return el
    return None
