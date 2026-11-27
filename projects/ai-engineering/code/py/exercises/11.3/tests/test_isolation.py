"""Exercise 11.3's tests, the Python twin of the TypeScript ones."""

from __future__ import annotations

import pytest

from bookrun.target import load

solution = load("index")
MemoryScope = solution.MemoryScope


def test_stores_a_fact_under_its_scope_and_reads_it_back_there() -> None:
    store = MemoryScope()
    memory = store.remember(
        "invoices", "sam", "Prefers invoices by email.", "semantic"
    )
    assert memory["id"] == "mem-1"
    assert memory["createdAt"] == "2026-11-21"
    assert memory["scope"] == "invoices"
    assert [m["text"] for m in store.recall("invoices", "sam", "invoices")] == [
        "Prefers invoices by email."
    ]


def test_does_not_let_one_task_read_another_tasks_facts() -> None:
    store = MemoryScope()
    store.remember("invoices", "sam", "Prefers invoices by email.", "semantic")
    store.remember("recruiting", "sam", "Prefers a video call.", "semantic")

    # Same user, same query, different scope: nothing comes back.
    assert store.recall("recruiting", "sam", "invoices") == []
    assert store.recall("invoices", "sam", "video") == []
    # An empty query does not cross the boundary either.
    assert [m["text"] for m in store.recall("recruiting", "sam", "")] == [
        "Prefers a video call."
    ]


def test_keeps_two_scopes_for_the_same_user_apart_in_the_list_too() -> None:
    store = MemoryScope()
    store.remember("invoices", "sam", "Invoice 41 was late.", "episodic")
    store.remember("recruiting", "sam", "Interview on Tuesday.", "episodic")
    assert [m["text"] for m in store.list("invoices", "sam")] == [
        "Invoice 41 was late."
    ]
    assert [m["text"] for m in store.list("recruiting", "sam")] == [
        "Interview on Tuesday."
    ]


def test_names_the_scopes_it_holds_sorted() -> None:
    store = MemoryScope()
    store.remember("recruiting", "sam", "Interview on Tuesday.", "episodic")
    store.remember("invoices", "sam", "Invoice 41 was late.", "episodic")
    store.remember("invoices", "alex", "Invoice 42 was late.", "episodic")
    assert store.scopes() == ["invoices", "recruiting"]


def test_does_not_let_one_task_forget_another_tasks_fact() -> None:
    store = MemoryScope()
    memory = store.remember(
        "invoices", "sam", "Prefers invoices by email.", "semantic"
    )
    assert store.forget("recruiting", "sam", memory["id"]) is False
    assert len(store.list("invoices", "sam")) == 1
    assert store.forget("invoices", "sam", memory["id"]) is True
    assert store.list("invoices", "sam") == []
    # Forgetting it twice returns False the second time.
    assert store.forget("invoices", "sam", memory["id"]) is False


def test_does_not_let_one_task_forget_another_users_fact() -> None:
    store = MemoryScope()
    memory = store.remember(
        "invoices", "sam", "Prefers invoices by email.", "semantic"
    )
    assert store.forget("invoices", "alex", memory["id"]) is False
    assert len(store.list("invoices", "sam")) == 1


def test_rejects_a_blank_scope_user_fact_or_kind() -> None:
    store = MemoryScope()
    with pytest.raises(ValueError):
        store.remember("", "sam", "A fact.", "semantic")
    with pytest.raises(ValueError):
        store.remember("   ", "sam", "A fact.", "semantic")
    with pytest.raises(ValueError):
        store.remember("invoices", "", "A fact.", "semantic")
    with pytest.raises(ValueError):
        store.remember("invoices", "sam", "  ", "semantic")
    with pytest.raises(ValueError):
        store.remember("invoices", "sam", "A fact.", "nonsense")


def test_counts_the_ids_across_every_scope() -> None:
    store = MemoryScope()
    assert store.remember("a", "sam", "One.", "semantic")["id"] == "mem-1"
    assert store.remember("b", "sam", "Two.", "semantic")["id"] == "mem-2"
    assert store.remember("a", "sam", "Three.", "semantic")["id"] == "mem-3"
