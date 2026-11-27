/**
 * Exercise 16.3: context-enhanced text-to-SQL (TypeScript starter).
 *
 * YOUR TASK: build the prompt and measure translation accuracy by EXECUTING
 * recorded SQL against SQLite and comparing rows, not by matching SQL text.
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
  _question: string,
  _tables: readonly TableSchema[],
  _context?: SchemaContext,
): string {
  throw new Error(
    "TODO: buildContextEnhancedPrompt - format schema and context into a prompt",
  );
}

export function evaluateSqlAccuracy(
  _cases: readonly SqlCase[],
  _provider: RecordedSqlProvider,
  _db: DatabaseSync,
  _tables: readonly TableSchema[],
  _context?: SchemaContext,
): AccuracyReport {
  throw new Error(
    "TODO: evaluateSqlAccuracy - execute recorded SQL and compare rows",
  );
}
