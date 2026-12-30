"""Exercise 10.2's tests. The TypeScript twin is in ``code/ts/exercises/10.2/tests/``."""

from __future__ import annotations

import pytest

from bookrun.target import load

module = load("index")
VersionedRegistry = module.VersionedRegistry
promptHash = module.promptHash

V1 = {"task": "Classify the ticket."}
V2 = {"task": "Classify the ticket and explain why."}


def test_registers_the_first_version_as_version_1() -> None:
    registry = VersionedRegistry()
    first = registry.register("triage", V1)
    assert first["id"] == "triage"
    assert first["version"] == 1
    assert first["hash"] == promptHash(V1)


def test_returns_the_same_version_when_the_same_content_is_registered_again() -> None:
    registry = VersionedRegistry()
    first = registry.register("triage", V1)
    again = registry.register("triage", V1)
    assert again["version"] == 1
    assert again["hash"] == first["hash"]
    assert len(registry.list("triage")) == 1


def test_adds_the_next_version_when_the_content_differs_keeping_the_old_one() -> None:
    registry = VersionedRegistry()
    registry.register("triage", V1)
    second = registry.register("triage", V2)
    assert second["version"] == 2
    assert second["hash"] != promptHash(V1)
    assert len(registry.list("triage")) == 2
    assert registry.get("triage", 1)["hash"] == promptHash(V1)


def test_refuses_to_overwrite_a_version_with_different_content() -> None:
    registry = VersionedRegistry()
    registry.register("triage", V1)
    registry.register("triage", V2)
    with pytest.raises(ValueError, match="version 1 of triage already holds different content"):
        registry.register_version("triage", 1, {"task": "Something else."})
    with pytest.raises(ValueError, match="version 2 of triage already holds different content"):
        registry.register_version("triage", 2, {"task": "Something else."})
    # Nothing was written.
    assert len(registry.list("triage")) == 2


def test_refuses_a_version_number_that_does_not_exist_yet() -> None:
    registry = VersionedRegistry()
    registry.register("triage", V1)
    with pytest.raises(ValueError, match="version 3 of triage does not exist yet"):
        registry.register_version("triage", 3, V2)


def test_counts_a_return_to_older_content_as_a_new_version() -> None:
    registry = VersionedRegistry()
    registry.register("triage", V1)
    registry.register("triage", V2)
    assert registry.register("triage", V1)["version"] == 3
    assert len(registry.list("triage")) == 3


def test_lets_you_pin_the_next_free_number() -> None:
    registry = VersionedRegistry()
    registry.register("triage", V1)
    assert registry.register_version("triage", 2, V2)["version"] == 2
    assert registry.get("triage", 2)["hash"] == promptHash(V2)


def test_allows_the_same_content_under_the_same_version_number() -> None:
    registry = VersionedRegistry()
    first = registry.register("triage", V1)
    again = registry.register_version("triage", 1, V1)
    assert again["version"] == 1
    assert again["hash"] == first["hash"]
    assert len(registry.list("triage")) == 1


def test_reports_which_versions_are_live_newest_first() -> None:
    registry = VersionedRegistry()
    registry.register("triage", V1)
    registry.register("triage", V2)
    registry.register("summary", V1)
    assert registry.live() == [
        {"id": "summary", "version": 1},
        {"id": "triage", "version": 2},
        {"id": "triage", "version": 1},
    ]
