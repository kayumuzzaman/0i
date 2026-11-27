/**
 * Lab 16: Tools and Function Calling (TypeScript starter).
 *
 * YOUR TASK: Implement the tools and tool-calling execution harness.
 *
 * 1. search_issues: Query Kestrel's issue tracker JSONL by keyword.
 * 2. isSafeReadOnlySql: Validate that SQL is strictly read-only and safe.
 * 3. query_sql: Safe SQL execution tool against SQLite.
 * 4. runAgentTurn: Multi-turn tool execution loop using ToolRegistry.
 */

import type { DatabaseSync } from "node:sqlite";
import type {
  AgentMessage,
  AgentState,
  MockAgentProvider,
  ToolDefinition,
  ToolRegistry,
} from "../../../shared/agents/index.ts";

export interface IssueRecord {
  id: string;
  title: string;
  status: string;
  priority: string;
  category: string;
  body?: string;
  created_at?: string;
}

export interface IncidentRecord {
  id: string;
  severity: string;
  title: string;
  duration_minutes: number;
  affected_requests: number;
  started_at: string;
}

export function getDefaultIssuesPath(): string {
  return new URL(
    "../../../../shared/kestrel/full/issues.jsonl",
    import.meta.url,
  ).pathname;
}

export function getDefaultIncidentsPath(): string {
  return new URL(
    "../../../../shared/kestrel/full/incidents.csv",
    import.meta.url,
  ).pathname;
}

export function loadIssues(_filePath?: string): IssueRecord[] {
  throw new Error(
    "TODO: loadIssues - parse JSONL lines and return IssueRecord[]",
  );
}

export function createSearchIssuesTool(_issuesPath?: string): ToolDefinition<{
  query: string;
  limit?: number;
}> {
  throw new Error(
    "TODO: createSearchIssuesTool - return ToolDefinition with search logic",
  );
}

export function isSafeReadOnlySql(_sql: string): {
  safe: boolean;
  reason?: string;
} {
  throw new Error(
    "TODO: isSafeReadOnlySql - block destructive keywords and multiple statements",
  );
}

export function seedDatabase(
  _db: DatabaseSync,
  _issuesPath?: string,
  _incidentsPath?: string,
): void {
  throw new Error(
    "TODO: seedDatabase - create tables and seed Kestrel records",
  );
}

export function createSqlTool(_options?: {
  db?: DatabaseSync;
  issuesPath?: string;
  incidentsPath?: string;
}): ToolDefinition<{ query: string }> {
  throw new Error("TODO: createSqlTool - return query_sql tool definition");
}

export async function runAgentTurn(_options: {
  registry: ToolRegistry;
  provider:
    | MockAgentProvider
    | {
        generateNext: (
          history: readonly AgentMessage[],
        ) => Promise<AgentMessage>;
      };
  messages: AgentMessage[];
  maxSteps?: number;
}): Promise<AgentState> {
  throw new Error("TODO: runAgentTurn - multi-turn tool execution loop");
}

export type ResponsesParams = unknown;
export interface ResponsesSeam {
  responses: {
    create(params: ResponsesParams): Promise<{ output: unknown[] }>;
  };
}

export function recordedResponsesProvider(
  _script: readonly (readonly unknown[])[],
): ResponsesSeam & { calls: ResponsesParams[] } {
  throw new Error(
    "TODO: recordedResponsesProvider - deterministic recorded seam",
  );
}

export async function runAgentTurnWithResponses(_options: {
  registry: ToolRegistry;
  provider: ResponsesSeam;
  tools: readonly ToolDefinition[];
  messages: AgentMessage[];
  maxSteps?: number;
  model?: string;
}): Promise<AgentState> {
  throw new Error("TODO: runAgentTurnWithResponses - drive the Responses seam");
}
