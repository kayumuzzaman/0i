"""Tests for Exercise 20.1: Worker Agent Router."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_routes_search_and_doc_queries_to_researcher() -> None:
    assert ex.route_task("Find docs for Vector Index") == "researcher"
    assert ex.route_task("Learn about memory architectures") == "researcher"


def test_routes_code_and_implementation_tasks_to_coder() -> None:
    assert ex.route_task("Implement binary search tree") == "coder"
    assert ex.route_task("Fix null pointer bug in gateway") == "coder"


def test_routes_verification_tasks_to_reviewer() -> None:
    assert ex.route_task("Review pull request #42") == "reviewer"
    assert ex.route_task("Verify compliance with EU AI Act") == "reviewer"
