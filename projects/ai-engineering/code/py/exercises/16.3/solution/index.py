"""Exercise 16.3: context-enhanced text-to-SQL, with a MEASURED accuracy eval.

A recorded SQL provider is injected at a typed seam. Accuracy is not decided
by matching SQL text: each recorded query is executed against a real SQLite
database and its result rows are compared with the expected rows.
"""

from __future__ import annotations

import json
import re
import sqlite3
from typing import Any, Protocol, TypedDict


class ColumnInfo(TypedDict):
    name: str
    type: str


class TableSchema(TypedDict):
    tableName: str
    columns: list[ColumnInfo]


class SchemaContext(TypedDict, total=False):
    columnDescriptions: dict[str, str]
    metricDefinitions: dict[str, str]
    dataFreshness: str
    businessRules: list[str]


class SqlCase(TypedDict):
    question: str
    expectedRows: list[dict[str, Any]]


class RecordedSqlProvider(Protocol):
    def translate(self, prompt: str) -> str: ...


class CaseResult(TypedDict):
    question: str
    sql: str
    correct: bool
    rows: list[dict[str, Any]]
    expectedRows: list[dict[str, Any]]


class AccuracyReport(TypedDict):
    total: int
    correct: int
    accuracy: float
    cases: list[CaseResult]


def build_context_enhanced_prompt(
    question: str,
    tables: list[TableSchema],
    context: SchemaContext | None = None,
) -> str:
    parts: list[str] = [
        "You are a text-to-SQL translator for SQLite/PostgreSQL.",
        "Database Schema:",
    ]
    for table in tables:
        col_defs = ", ".join(f"{c['name']} {c['type']}" for c in table["columns"])
        parts.append(f"- Table {table['tableName']} ({col_defs})")
    if context:
        parts.append("\nDomain Context & Semantic Layer:")
        if "dataFreshness" in context:
            parts.append(f"- Data Freshness: {context['dataFreshness']}")
        if "columnDescriptions" in context:
            parts.append("- Column Descriptions:")
            for col, desc in context["columnDescriptions"].items():
                parts.append(f"  * {col}: {desc}")
        if "metricDefinitions" in context:
            parts.append("- Metric Definitions:")
            for metric, formula in context["metricDefinitions"].items():
                parts.append(f"  * {metric}: {formula}")
        rules = context.get("businessRules")
        if rules:
            parts.append("- Business Rules:")
            for rule in rules:
                parts.append(f"  * {rule}")
    parts.append(f"\nUser Question: {question}")
    parts.append("Generate only the SQL query without markdown code fence or explanation.")
    return "\n".join(parts)


def _canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def evaluate_sql_accuracy(
    cases: list[SqlCase],
    provider: RecordedSqlProvider,
    db: sqlite3.Connection,
    tables: list[TableSchema],
    context: SchemaContext | None = None,
) -> AccuracyReport:
    """Execute each recorded query and compare actual rows to expected rows."""
    details: list[CaseResult] = []
    for case in cases:
        prompt = build_context_enhanced_prompt(case["question"], tables, context)
        sql = provider.translate(prompt)
        rows: list[dict[str, Any]] = []
        correct = False
        if re.match(r"^(SELECT|WITH|EXPLAIN)\b", sql.strip(), re.IGNORECASE):
            try:
                cursor = db.execute(sql)
                rows = [dict(row) for row in cursor.fetchall()]
                correct = _canonical(rows) == _canonical(case["expectedRows"])
            except sqlite3.Error:
                correct = False
        details.append(
            {
                "question": case["question"],
                "sql": sql,
                "correct": correct,
                "rows": rows,
                "expectedRows": case["expectedRows"],
            }
        )
    correct_count = sum(1 for d in details if d["correct"])
    return {
        "total": len(details),
        "correct": correct_count,
        "accuracy": correct_count / len(details) if details else 0.0,
        "cases": details,
    }
