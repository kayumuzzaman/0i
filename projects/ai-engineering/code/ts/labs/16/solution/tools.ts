/**
 * Lab 16: Tools and Function Calling (TypeScript solution).
 *
 * Implements search_issues over Kestrel issues.jsonl, safe read-only
 * text-to-SQL over SQLite, and a multi-turn tool execution loop using
 * the shared agent layer (shared/agents).
 */

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type OpenAI from "openai";
import {
  type AgentMessage,
  type AgentState,
  fromResponsesItems,
  type MockAgentProvider,
  type ResponsesItem,
  type ToolDefinition,
  type ToolRegistry,
  toResponsesItems,
  toResponsesTools,
} from "../../../shared/agents/index.ts";

/** The installed SDK's Responses request shape, used as a typed provider seam. */
export type ResponsesParams = Parameters<OpenAI["responses"]["create"]>[0];

export interface ResponsesSeam {
  responses: {
    create(params: ResponsesParams): Promise<{ output: ResponsesItem[] }>;
  };
}

/** A deterministic recorded provider injected at the Responses seam. */
export function recordedResponsesProvider(
  script: readonly (readonly ResponsesItem[])[],
): ResponsesSeam & { calls: ResponsesParams[] } {
  const calls: ResponsesParams[] = [];
  return {
    calls,
    responses: {
      create: async (params) => {
        calls.push(params);
        const turn = calls.length - 1;
        if (turn >= script.length) throw new Error("Recorded script exhausted");
        return { output: [...script[turn]] };
      },
    },
  };
}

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

/**
 * Resolves default path to Kestrel issues.jsonl.
 */
export function getDefaultIssuesPath(): string {
  return new URL(
    "../../../../shared/kestrel/full/issues.jsonl",
    import.meta.url,
  ).pathname;
}

/**
 * Resolves default path to Kestrel incidents.csv.
 */
export function getDefaultIncidentsPath(): string {
  return new URL(
    "../../../../shared/kestrel/full/incidents.csv",
    import.meta.url,
  ).pathname;
}

/**
 * Parses one CSV record into fields, honoring double-quoted fields that contain
 * commas and escaped quotes (`""`). A plain `line.split(",")` corrupts rows
 * whose `summary`/`mitigation` fields contain commas, shifting every later
 * column; this matches Python's `csv.reader` so both tracks agree.
 */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      fields.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Loads issues from a JSONL file, ignoring synthetic comment lines.
 */
export function loadIssues(filePath?: string): IssueRecord[] {
  const path = filePath || getDefaultIssuesPath();
  const raw = readFileSync(path, "utf-8");
  const issues: IssueRecord[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    issues.push(JSON.parse(trimmed) as IssueRecord);
  }
  return issues;
}

/**
 * Creates the search_issues tool definition.
 */
export function createSearchIssuesTool(issuesPath?: string): ToolDefinition<{
  query: string;
  limit?: number;
}> {
  return {
    name: "search_issues",
    description:
      "Search Kestrel issue tracker by keyword across title, body, and id",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search keyword to match against issues",
        },
        limit: {
          type: "integer",
          description:
            "Maximum number of matching issues to return (default 5)",
        },
      },
      required: ["query"],
    },
    execute: (args: { query: string; limit?: number }) => {
      const q = args.query.toLowerCase();
      const limit =
        typeof args.limit === "number" && args.limit > 0 ? args.limit : 5;
      const all = loadIssues(issuesPath);
      const matches = all.filter((issue) => {
        const idMatch = issue.id.toLowerCase().includes(q);
        const titleMatch = issue.title.toLowerCase().includes(q);
        const bodyMatch = issue.body
          ? issue.body.toLowerCase().includes(q)
          : false;
        return idMatch || titleMatch || bodyMatch;
      });

      const sliced = matches.slice(0, limit).map((m) => ({
        id: m.id,
        title: m.title,
        status: m.status,
        priority: m.priority,
        category: m.category,
      }));

      return {
        query: args.query,
        count: sliced.length,
        totalMatches: matches.length,
        issues: sliced,
      };
    },
  };
}

/**
 * Validates whether a SQL query is strictly read-only and safe to execute.
 * Blocks DROP, DELETE, INSERT, UPDATE, ALTER, TRUNCATE, CREATE, REPLACE,
 * multiple semicolon-delimited statements, and ensures query starts with
 * SELECT, WITH, or EXPLAIN.
 */
export function isSafeReadOnlySql(sql: string): {
  safe: boolean;
  reason?: string;
} {
  if (!sql || typeof sql !== "string") {
    return { safe: false, reason: "SQL query must be a non-empty string" };
  }

  // Strip single-line comments (-- ...) and multi-line comments (/* ... */)
  const stripped = sql
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim();

  if (!stripped) {
    return {
      safe: false,
      reason: "SQL query is empty after stripping comments",
    };
  }

  // Remove one optional trailing semicolon
  const withoutTrailingSemicolon = stripped.replace(/;+\s*$/, "").trim();

  // Check for multiple semicolon-delimited queries
  if (withoutTrailingSemicolon.includes(";")) {
    return {
      safe: false,
      reason: "Multiple SQL statements are not permitted",
    };
  }

  // Hide quoted literals/identifiers before inspecting keywords: a legitimate
  // read such as LIKE '%update%' or a column named "update log" must not be
  // mistaken for a write. SQL escapes a quote inside a literal by doubling it.
  const withoutLiterals = withoutTrailingSemicolon.replace(
    /'(?:''|[^'])*'|"(?:""|[^"])*"/g,
    "''",
  );

  // Forbidden destructive keywords checked on word boundaries. `replace()` is
  // an ordinary read-only scalar function, so only the REPLACE statement form
  // (which cannot pass the start-keyword check anyway) is treated as a write.
  const forbiddenPattern =
    /\b(DROP|DELETE|INSERT|UPDATE|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|ATTACH|DETACH|VACUUM|PRAGMA)\b|\bREPLACE\b(?!\s*\()/i;
  const match = withoutLiterals.match(forbiddenPattern);
  if (match) {
    return {
      safe: false,
      reason: `Destructive or modifying SQL statements are forbidden: ${match[0].toUpperCase()}`,
    };
  }

  // Check start keyword
  const startsWithReadOnly = /^(SELECT|WITH|EXPLAIN)\b/i.test(
    withoutTrailingSemicolon,
  );
  if (!startsWithReadOnly) {
    return {
      safe: false,
      reason: "Query must start with SELECT, WITH, or EXPLAIN",
    };
  }

  return { safe: true };
}

/**
 * Seeds SQLite database with Kestrel issues and incidents.
 */
export function seedDatabase(
  db: DatabaseSync,
  issuesPath?: string,
  incidentsPath?: string,
): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS issues (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      duration_minutes INTEGER,
      affected_requests INTEGER,
      started_at TEXT
    );
  `);

  // Insert issues
  const issues = loadIssues(issuesPath);
  const insertIssue = db.prepare(
    "INSERT OR REPLACE INTO issues (id, title, status, priority, category, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  for (const item of issues) {
    insertIssue.run(
      item.id,
      item.title,
      item.status,
      item.priority,
      item.category,
      item.created_at || null,
    );
  }

  // Insert incidents from CSV
  const incPath = incidentsPath || getDefaultIncidentsPath();
  const incRaw = readFileSync(incPath, "utf-8");
  const insertInc = db.prepare(
    "INSERT OR REPLACE INTO incidents (id, severity, title, duration_minutes, affected_requests, started_at) VALUES (?, ?, ?, ?, ?, ?)",
  );

  const lines = incRaw.split("\n");
  let headerSkipped = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!headerSkipped) {
      headerSkipped = true;
      continue;
    }
    // CSV fields: id,tenant_id,access_groups,issue_id,doc_id,title,summary,mitigation,severity,started_at,resolved_at,duration_minutes,affected_requests,...
    const parts = parseCsvLine(trimmed);
    if (parts.length >= 13) {
      const id = parts[0]?.trim();
      const title = parts[5]?.trim() || "";
      const severity = parts[8]?.trim() || "SEV3";
      const startedAt = parts[9]?.trim() || "";
      const duration = Number.parseInt(parts[11]?.trim() || "0", 10);
      const affected = Number.parseInt(parts[12]?.trim() || "0", 10);
      if (id) {
        insertInc.run(id, severity, title, duration, affected, startedAt);
      }
    }
  }
}

/**
 * Creates the safe read-only query_sql tool definition.
 */
export function createSqlTool(options?: {
  db?: DatabaseSync;
  issuesPath?: string;
  incidentsPath?: string;
}): ToolDefinition<{ query: string }> {
  const db = options?.db || new DatabaseSync(":memory:");
  seedDatabase(db, options?.issuesPath, options?.incidentsPath);
  // Defence in depth: the keyword guard is a teaching example of an AST-style
  // check, but the database itself refuses writes for the lifetime of the tool.
  // A real deployment uses a read-only role against the shared Postgres (see
  // the chapter's note on what this lab does not yet do).
  db.exec("PRAGMA query_only = ON");

  return {
    name: "query_sql",
    description:
      "Execute a safe read-only SQL query against the Kestrel operational database",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Read-only SQL query to execute (SELECT, WITH, EXPLAIN only)",
        },
      },
      required: ["query"],
    },
    execute: (args: { query: string }) => {
      const check = isSafeReadOnlySql(args.query);
      if (!check.safe) {
        throw new Error(check.reason || "Unsafe SQL query rejected");
      }

      const stmt = db.prepare(args.query);
      const rows = stmt.all() as Record<string, unknown>[];
      return {
        query: args.query,
        rowCount: rows.length,
        rows,
      };
    },
  };
}

/**
 * Multi-turn tool execution harness.
 * Coordinates model predictions, tool invocation via ToolRegistry,
 * feeds tool results back as messages, and enforces step budgets.
 */
export async function runAgentTurn(options: {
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
  const { registry, provider } = options;
  const maxSteps = options.maxSteps ?? 5;
  const messages: AgentMessage[] = [...options.messages];
  let step = 0;

  while (step < maxSteps) {
    step += 1;
    const response = await provider.generateNext(messages);

    if (!response.toolCalls || response.toolCalls.length === 0) {
      messages.push(response);
      return {
        messages,
        step,
        maxSteps,
        status: "completed",
      };
    }

    // Model requested tool calls
    messages.push(response);

    // Execute tool calls safely using registry
    const results = await registry.executeParallel(response.toolCalls);

    // Append tool result messages
    for (const res of results) {
      messages.push({
        role: "tool",
        content: JSON.stringify(
          res.isError ? { error: res.error } : res.result,
        ),
        toolResult: res,
      });
    }
  }

  return {
    messages,
    step,
    maxSteps,
    status: "budget_exceeded",
  };
}

/**
 * Multi-turn loop that drives a recorded provider through the Responses seam.
 * Wire items are converted with the shared converters; tool calls come from
 * the provider's recorded `function_call` items, never from authored text.
 */
export async function runAgentTurnWithResponses(options: {
  registry: ToolRegistry;
  provider: ResponsesSeam;
  tools: readonly ToolDefinition[];
  messages: AgentMessage[];
  maxSteps?: number;
  model?: string;
}): Promise<AgentState> {
  const { registry, provider, tools } = options;
  const maxSteps = options.maxSteps ?? 5;
  const model = options.model ?? "recorded-fixture";
  const responsesTools = toResponsesTools(tools);
  const messages: AgentMessage[] = [...options.messages];
  let step = 0;

  while (step < maxSteps) {
    step += 1;
    const response = await provider.responses.create({
      model,
      input: toResponsesItems(messages) as ResponsesParams["input"],
      tools: responsesTools,
    });
    // One response can hold several messages: reasoning, then text, then calls.
    const parsed = fromResponsesItems(response.output);
    if (parsed.length === 0) break;
    messages.push(...parsed);
    const calls = parsed.flatMap((message) => message.toolCalls ?? []);
    if (calls.length === 0) {
      return { messages, step, maxSteps, status: "completed" };
    }
    const results = await registry.executeParallel(calls);
    for (const res of results) {
      messages.push({
        role: "tool",
        content: JSON.stringify(
          res.isError ? { error: res.error } : res.result,
        ),
        toolResult: res,
      });
    }
  }

  return { messages, step, maxSteps, status: "budget_exceeded" };
}
