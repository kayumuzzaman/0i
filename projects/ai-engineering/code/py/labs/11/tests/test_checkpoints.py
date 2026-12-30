"""Lab 11's checkpoint tests, the Python twin of the TypeScript ones.

The token counts below are hand-checkable: ``estimateTokens(text)`` is
``ceil(utf8 bytes / 4)``, so a reader can count the bytes of each string and
divide by four.

    "The user's name is Sam."                        23 bytes ->  6 tokens
    "Sam asked about the deployment last week."      41 bytes -> 11 tokens
    "Release notes: the cache fix ships on Friday."  45 bytes -> 12 tokens
    the system section                              122 bytes -> 31 tokens
"""

from pathlib import Path
from typing import Any

import pytest

from bookrun.target import load
from shared.prompts.builder import estimateTokens

solution = load("index")

MemoryStore = solution.MemoryStore
packContext = solution.packContext
compact = solution.compact
SYSTEM_ROLE = solution.SYSTEM_ROLE
DEFAULT_SYSTEM_TASK = solution.DEFAULT_SYSTEM_TASK

PROFILE = "The user's name is Sam."
HISTORY = "Sam asked about the deployment last week."
DOCUMENT = "Release notes: the cache fix ships on Friday."

SYSTEM_TEXT = f"## ROLE\n{SYSTEM_ROLE}\n\n## TASK\n{DEFAULT_SYSTEM_TASK}"

#: The sources are listed in the order they would arrive, which is not the
#: order of their priority: the packer must reorder them.
SOURCES: list[dict[str, Any]] = [
    {"id": "history", "origin": "history", "text": HISTORY, "priority": 5},
    {"id": "doc", "origin": "retrieval", "text": DOCUMENT, "priority": 1},
    {"id": "profile", "origin": "profile", "text": PROFILE, "priority": 10},
]

FIXED_DATE = "2026-11-21"


def fixed_now() -> str:
    return FIXED_DATE


# checkpoint 1: the lab works offline, with the recordings only


def test_packs_recalls_and_forgets_without_any_network_or_key() -> None:
    store = MemoryStore({"now": fixed_now})
    memory = store.remember("sam", "Prefers dark mode.", "semantic")
    assert memory["id"] == "mem-1"
    assert memory["createdAt"] == FIXED_DATE

    recalled = store.recall("sam", "dark mode")
    assert [m["text"] for m in recalled["memories"]] == ["Prefers dark mode."]
    assert recalled["agedOut"] == []

    assert store.forget("sam", memory["id"]) is True
    assert store.forget("sam", memory["id"]) is False
    assert store.recall("sam", "dark")["memories"] == []


def test_keeps_the_recorded_sessions_facts_across_sessions_when_a_path_is_given(
    tmp_path: Path,
) -> None:
    path = str(tmp_path / "memory.json")
    first = MemoryStore({"path": path, "now": fixed_now})
    first.remember("sam", "Prefers dark mode.", "semantic")
    first.remember("sam", "Deploys on Fridays.", "procedural")

    # A second store over the same file is a second session.
    second = MemoryStore({"path": path, "now": fixed_now})
    assert [m["text"] for m in second.list("sam")] == [
        "Deploys on Fridays.",
        "Prefers dark mode.",
    ]
    assert "Prefers dark mode." in Path(path).read_text(encoding="utf-8")


# checkpoint 2: the packer respects the budget


def test_counts_the_system_section_and_every_source_with_the_shared_estimate() -> None:
    result = packContext(SOURCES, 100)
    assert estimateTokens(SYSTEM_TEXT) == 31
    assert estimateTokens(PROFILE) == 6
    assert estimateTokens(HISTORY) == 11
    assert estimateTokens(DOCUMENT) == 12
    # 31 + 6 + 11 + 12 = 60, and 60 <= 100: everything is packed.
    assert [item["id"] for item in result["packed"]] == [
        "profile",
        "history",
        "doc",
    ]
    assert result["tokens"] == 60
    assert result["budget"] == 100
    assert result["system"] == SYSTEM_TEXT


def test_drops_the_lowest_priority_source_first_when_the_budget_runs_out() -> None:
    # 31 + 6 = 37, then 37 + 11 = 48 fits, but 48 + 12 = 60 does not.
    result = packContext(SOURCES, 50)
    assert [item["id"] for item in result["packed"]] == ["profile", "history"]
    assert result["tokens"] == 48
    assert [item["id"] for item in result["dropped"]] == ["doc"]
    assert result["tokens"] <= result["budget"]


def test_keeps_the_reserve_out_of_the_window_and_names_the_reason() -> None:
    # With a reserve of 20 the effective budget is 40: 31 + 6 = 37 fits,
    # 37 + 11 = 48 does not. 48 <= 60, so the source would have fitted
    # without the reserve: the reason is "reserve", not "budget".
    result = packContext(SOURCES, 60, {"reserve": 20})
    assert [item["id"] for item in result["packed"]] == ["profile"]
    assert result["tokens"] == 37
    assert [item["reason"] for item in result["dropped"]] == ["reserve", "reserve"]
    assert result["budget"] == 60


def test_names_a_source_that_does_not_fit_at_all_as_a_budget_drop() -> None:
    # 31 + 6 = 37 fits; 37 + 11 = 48 does not, and 48 > 45 even with no reserve.
    result = packContext(SOURCES, 45)
    assert [item["id"] for item in result["packed"]] == ["profile"]
    assert [item["reason"] for item in result["dropped"]] == ["budget", "budget"]


def test_never_exceeds_the_budget_at_any_boundary() -> None:
    # The sweep starts at 31, not 30: the system section alone is 31 tokens
    # and it is not droppable, so at a budget of 30 the packer legitimately
    # returns 31. That is the one budget the packer cannot honour, and the
    # rule below starts just above it.
    #
    # The admission test is ``used + tokens <= effectiveBudget``, and this
    # sweep is what pins that operator: without it, ``<=`` could become ``<``
    # or ``<= budget + 1`` and every other test would still pass.
    for budget in range(31, 71):
        result = packContext(SOURCES, budget)
        assert result["tokens"] <= budget


# checkpoint 3: the packer names what it dropped and why


def test_gives_every_dropped_item_its_id_origin_tokens_and_a_reason() -> None:
    result = packContext(SOURCES, 50)
    assert result["dropped"] == [
        {
            "id": "doc",
            "origin": "retrieval",
            "text": DOCUMENT,
            "tokens": 12,
            "reason": "budget",
        }
    ]


def test_tries_the_sources_by_priority_and_in_the_given_order_when_asked() -> None:
    by_priority = packContext(SOURCES, 50)
    assert [item["id"] for item in by_priority["packed"]] == ["profile", "history"]
    # The given order is history, doc, profile: history takes 31 + 11 = 42,
    # doc would take 54 and does not fit, and profile takes 42 + 6 = 48.
    by_given = packContext(SOURCES, 50, {"order": "given"})
    assert [item["id"] for item in by_given["packed"]] == ["history", "profile"]
    assert [item["id"] for item in by_given["dropped"]] == ["doc"]


def test_reports_a_required_source_that_does_not_fit_and_says_it_was_required() -> None:
    # The question is the one source the packer must never drop. Here it is
    # 8 tokens and the system section is 31, so a budget of 37 leaves 6
    # tokens: not enough for the question. A budget of 39 is just enough.
    required: dict[str, Any] = {
        "id": "question",
        "origin": "user",
        "text": "When does the cache fix ship?",
        "priority": 100,
        "required": True,
    }
    ordinary = {**required, "required": False}

    # The required source that does not fit is reported with its own reason,
    # so a caller can tell it apart from an ordinary drop.
    tight = packContext([required], 37)
    assert tight["packed"] == []
    assert [item["reason"] for item in tight["dropped"]] == ["required"]

    # The same source without the flag is dropped like any other source.
    loose = packContext([ordinary], 37)
    assert loose["packed"] == []
    assert [item["reason"] for item in loose["dropped"]] == ["budget"]

    # And when it fits, the flag makes no difference at all.
    roomy = packContext([required], 39)
    assert [item["id"] for item in roomy["packed"]] == ["question"]
    assert roomy["dropped"] == []


# checkpoint 4: forgetting really removes the fact


def test_removes_the_memory_from_the_list_the_recall_and_the_file(
    tmp_path: Path,
) -> None:
    path = str(tmp_path / "memory.json")
    store = MemoryStore({"path": path, "now": fixed_now})
    keep = store.remember("sam", "Prefers dark mode.", "semantic")
    drop = store.remember("sam", "Deploys on Fridays.", "procedural")
    assert len(store.list("sam")) == 2

    assert store.forget("sam", drop["id"]) is True
    assert [m["id"] for m in store.list("sam")] == [keep["id"]]
    assert store.recall("sam", "fridays")["memories"] == []
    assert store.recall("sam", "fridays")["agedOut"] == []
    assert "Deploys on Fridays." not in Path(path).read_text(encoding="utf-8")

    # A fresh store over the same file does not know the fact either.
    fresh = MemoryStore({"path": path, "now": fixed_now})
    assert [m["id"] for m in fresh.list("sam")] == [keep["id"]]
    assert fresh.recall("sam", "fridays")["memories"] == []


def test_will_not_forget_another_users_fact() -> None:
    store = MemoryStore({"now": fixed_now})
    memory = store.remember("sam", "Prefers dark mode.", "semantic")
    assert store.forget("alex", memory["id"]) is False
    assert len(store.list("sam")) == 1
    assert store.forget("sam", "mem-999") is False


# the compaction helper

MESSAGES: list[dict[str, str]] = [
    {"role": "user", "text": "I am Sam, and I work on the cache team at Kestrel."},
    {"role": "assistant", "text": "Good to meet you, Sam. The cache team ships on Fridays."},
    {"role": "user", "text": "What is in the release notes?"},
    {"role": "assistant", "text": "The cache fix ships on Friday."},
]


def test_keeps_the_recent_turns_and_summarises_the_older_ones() -> None:
    # The turns cost 13, 14, 8 and 8 tokens. In a budget of 28 the two
    # recent turns (16 tokens) are kept; the two older ones (27 tokens)
    # become the summary "Earlier conversation: i am sam; good to meet",
    # which costs 11 tokens: cheaper than the turns it replaces, and
    # 16 + 11 = 27 fits the budget.
    result = compact(MESSAGES, 28)
    assert result["summary"] == "Earlier conversation: i am sam; good to meet"
    assert result["messages"][0]["text"] == result["summary"]
    assert [m["text"] for m in result["messages"][1:]] == [
        "What is in the release notes?",
        "The cache fix ships on Friday.",
    ]
    assert result["dropped"] == 2
    assert result["tokens"] == 27
    assert result["tokens"] <= 28


def test_drops_the_older_turns_when_the_summary_would_not_fit_the_budget() -> None:
    # The same turns in a budget of 20: the summary would need 16 + 11 = 27
    # tokens, so it is not worth having and the older turns go.
    result = compact(MESSAGES, 20)
    assert result["summary"] is None
    assert [m["text"] for m in result["messages"]] == [
        "What is in the release notes?",
        "The cache fix ships on Friday.",
    ]
    assert result["dropped"] == 2


def test_changes_nothing_when_everything_fits() -> None:
    messages = [
        {"role": "user", "text": "Hello."},
        {"role": "assistant", "text": "Hi."},
    ]
    result = compact(messages, 100)
    assert result["summary"] is None
    assert result["messages"] == messages
    assert result["dropped"] == 0


def test_rejects_a_blank_fact_and_an_unknown_kind() -> None:
    store = MemoryStore({"now": fixed_now})
    with pytest.raises(ValueError):
        store.remember("sam", "   ", "semantic")
    with pytest.raises(ValueError):
        store.remember("sam", "Prefers dark mode.", "nonsense")
