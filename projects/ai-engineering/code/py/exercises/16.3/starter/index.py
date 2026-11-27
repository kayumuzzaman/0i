"""Exercise 16.3: context-enhanced text-to-SQL (Python starter).

YOUR TASK: build the prompt and measure translation accuracy by EXECUTING
recorded SQL against SQLite and comparing rows, not by matching SQL text.
"""

from __future__ import annotations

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
    raise NotImplementedError("TODO: build_context_enhanced_prompt - format schema and context into a prompt")


def evaluate_sql_accuracy(
    cases: list[SqlCase],
    provider: RecordedSqlProvider,
    db: sqlite3.Connection,
    tables: list[TableSchema],
    context: SchemaContext | None = None,
) -> AccuracyReport:
    raise NotImplementedError("TODO: evaluate_sql_accuracy - execute recorded SQL and compare rows")
