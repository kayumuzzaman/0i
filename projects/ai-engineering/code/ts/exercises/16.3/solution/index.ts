/**
 * Exercise 16.3: context-enhanced text-to-SQL, with a MEASURED accuracy eval.
 *
 * A recorded SQL provider is injected at a typed seam. Accuracy is not decided
 * by matching SQL text: each recorded query is executed against a real SQLite
 * database and its result rows are compared with the expected rows. That makes
 * the number a measurement of what the SQL does, not of how it is spelled.
 */

import type { DatabaseSync } from "node:sqlite";

export interface ColumnInfo {
  name: string;
  type: string;
}

export interface TableSchema {
  tableName: string;
  columns: ColumnInfo[];
}

export interface SchemaContext {
  columnDescriptions?: Record<string, string>;
  metricDefinitions?: Record<string, string>;
  dataFreshness?: string;
  businessRules?: readonly string[];
}

export interface SqlCase {
  question: string;
  expectedRows: Record<string, unknown>[];
}

/** Typed provider seam: given the built prompt, return a recorded SQL query. */
export interface RecordedSqlProvider {
  translate(prompt: string): string;
}

export interface CaseResult {
  question: string;
  sql: string;
  correct: boolean;
  rows: Record<string, unknown>[];
  expectedRows: Record<string, unknown>[];
}

export interface AccuracyReport {
  total: number;
  correct: number;
  accuracy: number;
  cases: CaseResult[];
}

export function buildContextEnhancedPrompt(
  question: string,
  tables: readonly TableSchema[],
  context?: SchemaContext,
): string {
  const parts: string[] = [
    "You are a text-to-SQL translator for SQLite/PostgreSQL.",
    "Database Schema:",
  ];

  for (const table of tables) {
    const colDefs = table.columns.map((c) => `${c.name} ${c.type}`).join(", ");
    parts.push(`- Table ${table.tableName} (${colDefs})`);
  }

  if (context) {
    parts.push("\nDomain Context & Semantic Layer:");
    if (context.dataFreshness) {
      parts.push(`- Data Freshness: ${context.dataFreshness}`);
    }
    if (context.columnDescriptions) {
      parts.push("- Column Descriptions:");
      for (const [col, desc] of Object.entries(context.columnDescriptions)) {
        parts.push(`  * ${col}: ${desc}`);
      }
    }
    if (context.metricDefinitions) {
      parts.push("- Metric Definitions:");
      for (const [metric, formula] of Object.entries(
        context.metricDefinitions,
      )) {
        parts.push(`  * ${metric}: ${formula}`);
      }
    }
    if (context.businessRules && context.businessRules.length > 0) {
      parts.push("- Business Rules:");
      for (const rule of context.businessRules) {
        parts.push(`  * ${rule}`);
      }
    }
  }

  parts.push(`\nUser Question: ${question}`);
  parts.push(
    "Generate only the SQL query without markdown code fence or explanation.",
  );

  return parts.join("\n");
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(",")}}`;
}

/** Execute each recorded query and compare actual rows to expected rows. */
export function evaluateSqlAccuracy(
  cases: readonly SqlCase[],
  provider: RecordedSqlProvider,
  db: DatabaseSync,
  tables: readonly TableSchema[],
  context?: SchemaContext,
): AccuracyReport {
  const details: CaseResult[] = [];
  for (const testCase of cases) {
    const prompt = buildContextEnhancedPrompt(
      testCase.question,
      tables,
      context,
    );
    const sql = provider.translate(prompt);
    let rows: Record<string, unknown>[] = [];
    let correct = false;
    // Read-only guard: a mutating query never counts as a correct translation.
    if (/^(SELECT|WITH|EXPLAIN)\b/i.test(sql.trim())) {
      try {
        rows = db.prepare(sql).all() as Record<string, unknown>[];
        correct = canonical(rows) === canonical(testCase.expectedRows);
      } catch {
        correct = false;
      }
    }
    details.push({
      question: testCase.question,
      sql,
      correct,
      rows,
      expectedRows: testCase.expectedRows,
    });
  }
  const correct = details.filter((d) => d.correct).length;
  return {
    total: details.length,
    correct,
    accuracy: details.length === 0 ? 0 : correct / details.length,
    cases: details,
  };
}
