"""Test tags (spec section 12): offline is the default; local and live are opt-in."""

import pytest


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    for item in items:
        if (
            item.get_closest_marker("local") is None
            and item.get_closest_marker("live") is None
        ):
            item.add_marker(pytest.mark.offline)
