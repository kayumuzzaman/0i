"""Exercise 16.3: measured text-to-SQL accuracy (Python track)."""

from __future__ import annotations

import sqlite3

from bookrun.target import load

ex = load("index")

schema = [
    {
        "tableName": "incidents",
        "columns": [
            {"name": "id", "type": "TEXT"},
            {"name": "severity", "type": "TEXT"},
            {"name": "duration_minutes", "type": "INTEGER"},
        ],
    }
]

context = {
    "dataFreshness": "2026-01-15T00:00:00Z",
    "columnDescriptions": {
        "severity": "SEV-1 represents major outage, SEV-2 service degradation"
    },
    "businessRules": ["Critical incidents are SEV-1 and SEV-2 only"],
}

cases = [
    {
        "question": "How many critical incidents occurred?",
        "expectedRows": [{"total": 2}],
    }
]


def seed_db() -> sqlite3.Connection:
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.execute(
        "CREATE TABLE incidents (id TEXT, severity TEXT, duration_minutes INTEGER)"
    )
    db.executemany(
        "INSERT INTO incidents (id, severity, duration_minutes) VALUES (?, ?, ?)",
        [("INC-1", "SEV-1", 40), ("INC-2", "SEV-2", 20), ("INC-3", "SEV-3", 10)],
    )
    return db


class RecordedProvider:
    """A recorded provider whose SQL depends on the prompt it receives."""

    def __init__(self) -> None:
        self.prompts: list[str] = []

    def translate(self, prompt: str) -> str:
        self.prompts.append(prompt)
        if "Critical incidents are SEV-1 and SEV-2 only" in prompt:
            return (
                "SELECT COUNT(*) AS total FROM incidents "
                "WHERE severity IN ('SEV-1','SEV-2')"
            )
        return "SELECT COUNT(*) AS total FROM incidents"


def test_prompt_carries_schema_and_context() -> None:
    prompt = ex.build_context_enhanced_prompt(cases[0]["question"], schema, context)
    assert "Table incidents" in prompt
    assert "Data Freshness: 2026-01-15T00:00:00Z" in prompt
    assert "Critical incidents are SEV-1 and SEV-2 only" in prompt
    assert cases[0]["question"] in prompt


def test_accuracy_is_measured_from_executed_rows() -> None:
    db = seed_db()
    provider = RecordedProvider()

    naive = ex.evaluate_sql_accuracy(cases, provider, db, schema)
    assert naive["accuracy"] == 0
    assert naive["cases"][0]["rows"] == [{"total": 3}]

    with_context = ex.evaluate_sql_accuracy(cases, provider, db, schema, context)
    assert with_context["accuracy"] == 1
    assert with_context["cases"][0]["rows"] == cases[0]["expectedRows"]
    assert "SEV-1 and SEV-2 only" in provider.prompts[1]


def test_wrong_expected_rows_score_zero() -> None:
    db = seed_db()
    wrong = [{"question": cases[0]["question"], "expectedRows": [{"total": 99}]}]
    report = ex.evaluate_sql_accuracy(wrong, RecordedProvider(), db, schema, context)
    assert "SEV-1" in report["cases"][0]["sql"]
    assert report["accuracy"] == 0
