"""Tests for Exercise 20.2: Shared Context Scratchpad."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_stores_and_retrieves_key_value_context() -> None:
    pad = ex.SharedScratchpad()
    pad.set_key("current_schema", "CREATE TABLE users (id SERIAL PRIMARY KEY);")
    assert "CREATE TABLE users" in (pad.get_key("current_schema") or "")
    assert pad.get_key("unknown") is None


def test_appends_attributed_notes_and_renders_transcript() -> None:
    pad = ex.SharedScratchpad()
    pad.append_note("Architect", "Propose schema migration")
    pad.append_note("Security", "LGTM with index on id")

    notes = pad.get_notes()
    assert len(notes) == 2
    assert notes[0]["author"] == "Architect"

    transcript = pad.format_transcript()
    assert transcript == "[Architect] Propose schema migration\n[Security] LGTM with index on id"


def test_get_notes_returns_a_copy() -> None:
    pad = ex.SharedScratchpad()
    pad.append_note("Architect", "Propose schema migration")
    pad.get_notes().clear()
    assert len(pad.get_notes()) == 1
