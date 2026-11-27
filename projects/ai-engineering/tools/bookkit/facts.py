"""Volatile facts (quotas, prices, versions) with a source and a check date, and the staleness check."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path

from bookkit.checks import Problem
from bookkit.model import BookError, _read_json
from bookkit.regions import Region, RenderError

FACTS_FILE = Path("data") / "facts.json"
STALE_AFTER_DAYS = 90


@dataclass(frozen=True)
class Fact:
    id: str
    value: str
    unit: str
    source: str
    checked: date


def _bad(message: str) -> BookError:
    return BookError([Problem("error", "json", message, str(FACTS_FILE))])


def load_facts(root: Path) -> dict[str, Fact]:
    data = _read_json(Path(root) / FACTS_FILE, "facts.json")
    if not isinstance(data, dict):
        raise _bad("facts.json must be an object keyed by fact id")
    facts: dict[str, Fact] = {}
    for fact_id, entry in data.items():
        if not isinstance(entry, dict) or not all(isinstance(entry.get(k), str) for k in ("value", "unit", "source", "checked")):
            raise _bad(f"fact {fact_id} needs string value, unit, source and checked")
        try:
            checked = date.fromisoformat(entry["checked"])
        except ValueError:
            raise _bad(f"fact {fact_id} has an invalid checked date {entry['checked']!r} (want YYYY-MM-DD)") from None
        facts[fact_id] = Fact(fact_id, entry["value"], entry["unit"], entry["source"], checked)
    return facts


def check_facts(facts: dict[str, Fact], today: date) -> list[Problem]:
    problems = []
    for fact in facts.values():
        age = (today - fact.checked).days
        if age < 0:
            problems.append(Problem(
                "error", "fact-future",
                f"fact {fact.id} has a future check date {fact.checked.isoformat()}; record the actual verification date",
                fact.id))
        elif age > STALE_AFTER_DAYS:
            problems.append(Problem(
                "warning", "fact-stale",
                f"fact {fact.id} was last checked {fact.checked.isoformat()} ({age} days ago); re-check {fact.source}",
                fact.id))
    return problems


def render_fact(facts: dict[str, Fact], region: Region) -> str:
    fact_id = region.attrs.get("id")
    if fact_id is None or fact_id not in facts:
        raise RenderError("fact-unknown", f"unknown fact {fact_id!r}" if fact_id else "fact region has no id")
    return facts[fact_id].value
