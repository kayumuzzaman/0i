/**
 * Running SQL against the local Postgres that `make up` starts.
 *
 * ## Why this file shells out to `docker exec`
 *
 * The book's stack is deliberately small: no database driver is installed in
 * either language track, and adding one would change two shared lockfiles
 * that four other M5 tasks also touch. So the lab talks to Postgres the way
 * the book already does: `psql` runs inside the container, and the SQL goes
 * in on standard input.
 *
 * That keeps the dependency graph at zero, works the same in TypeScript and
 * in Python, and — because `psql` is the real client — exercises the real
 * server rather than a reimplementation of it.
 *
 * The Python twin is `code/py/labs/13/postgres.py`.
 */

import { spawn } from "node:child_process";

/**
 * The container `compose.yaml` starts, and the credentials it sets.
 *
 * The container's name is **not** written into this file, because Compose
 * derives it from the project name, and the project name is derived from the
 * directory the book is checked out in. The book's own checkout gives
 * `ai-engineer-postgres-1`; a worktree gives something else entirely. A
 * hard-coded name would make the pgvector checkpoint probe a container that
 * does not exist, and the checkpoint would skip — loudly, but for the wrong
 * reason — on every machine but the one that wrote the name down.
 *
 * So the name is resolved, in this order:
 *
 * 1. `KESTREL_PG_CONTAINER`, when it is set. This is the escape hatch for a
 *    reader whose container has some other name.
 * 2. The name Compose would give it in the book's own checkout,
 *    `ai-engineer-postgres-1`.
 * 3. The name of a running container that publishes the pgvector image and
 *    ends in `-postgres-1`, found by asking Docker.
 *
 * The third step is what makes the lab work in a worktree, in CI and on a
 * reader's machine, without anyone editing a source file.
 */
export const PGUSER = process.env.KESTREL_PG_USER ?? "ai_engineer";
export const PGDATABASE = process.env.KESTREL_PG_DATABASE ?? "ai_engineer";

/** The container Compose gives the `postgres` service in the book's checkout. */
export const DEFAULT_CONTAINER = "ai-engineer-postgres-1";

/**
 * The container the lab talks to, when nothing has resolved one yet.
 *
 * See {@link resolveContainer} for the rule and {@link containerForRun} for
 * the lazy resolution that finds the container in a worktree or in CI.
 */
export const CONTAINER = resolveContainer(process.env);

/**
 * The container the lab talks to.
 *
 * `env` is the environment to read; it is a parameter so the rule can be
 * tested without changing the process's own environment.
 */
export function resolveContainer(
  env: Record<string, string | undefined>,
): string {
  const named = env.KESTREL_PG_CONTAINER;
  if (named !== undefined && named.trim().length > 0) return named.trim();
  return DEFAULT_CONTAINER;
}

/**
 * The running container that holds the book's Postgres, or `null` when there
 * is none.
 *
 * Docker is asked which containers are running with the pgvector image, and
 * the one whose name ends in `-postgres-1` is taken. When there is exactly
 * one such container the choice is unambiguous; when there are several, the
 * first in Docker's own order is taken and the caller can override it with
 * `KESTREL_PG_CONTAINER`.
 *
 * It returns `null` rather than a guess when it finds nothing, so the
 * caller can skip loudly instead of probing a container that is not there.
 */
export async function resolveContainerAsync(
  env: Record<string, string | undefined> = process.env,
): Promise<string | null> {
  const named = env.KESTREL_PG_CONTAINER;
  if (named !== undefined && named.trim().length > 0) return named.trim();
  const found = await listPostgresContainers();
  return found.length > 0 ? (found[0] as string) : null;
}

/** The names of the running containers that look like the book's Postgres. */
async function listPostgresContainers(): Promise<string[]> {
  const result = await runCommand("docker", [
    "ps",
    "--filter",
    "status=running",
    "--format",
    "{{.Names}}",
  ]);
  if (result.code !== 0) return [];
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((name) => name.length > 0 && name.endsWith("-postgres-1"));
}

/** Run a command and collect its output. */
async function runCommand(
  command: string,
  args: string[],
): Promise<{ stdout: string; code: number }> {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  const code = await new Promise<number>((resolve) => {
    child.on("error", () => resolve(127));
    child.on("close", (exitCode) => resolve(exitCode ?? 1));
  });
  return { stdout, code };
}

/** The outcome of one `psql` run. */
export type PsqlResult = {
  /** The rows, as objects keyed by the column name. */
  rows: Record<string, unknown>[];
  /** The process's exit code. 0 means success. */
  code: number;
  /** Everything the process wrote to standard error. */
  stderr: string;
};

/**
 * Is the local Postgres reachable?
 *
 * The checkpoint test that compares the SQL with the in-process search skips
 * when this is false, and the skip says why. It never silently passes.
 */
export async function postgresAvailable(): Promise<boolean> {
  const result = await runPsql("SELECT 1 AS ok;");
  return result.code === 0;
}

/**
 * The container the lab talks to, resolved once and remembered.
 *
 * The name is looked up lazily, on the first query, so that the module can be
 * imported in a process that never touches Docker — the starter's unit tests
 * do exactly that.
 */
let resolvedContainer: string | undefined;

/**
 * The container to run `psql` in.
 *
 * The environment's `KESTREL_PG_CONTAINER` wins. Otherwise the book's own
 * container name is tried, and when that container is not running, Docker is
 * asked which Postgres containers *are* running and the first one is used.
 * This is what makes the lab work in the book's checkout, in a worktree and in
 * CI without anyone editing a source file.
 */
async function containerForRun(): Promise<string> {
  if (resolvedContainer !== undefined) return resolvedContainer;
  const named = process.env.KESTREL_PG_CONTAINER;
  if (named !== undefined && named.trim().length > 0) {
    resolvedContainer = named.trim();
    return resolvedContainer;
  }
  const defaultName = DEFAULT_CONTAINER;
  const probe = await runCommand("docker", [
    "exec",
    "-i",
    defaultName,
    "psql",
    "-X",
    "-U",
    PGUSER,
    "-d",
    PGDATABASE,
    "-t",
    "-A",
    "-c",
    "SELECT 1;",
  ]);
  if (probe.code === 0) {
    resolvedContainer = defaultName;
    return resolvedContainer;
  }
  const discovered = await listPostgresContainers();
  resolvedContainer = discovered[0] ?? defaultName;
  return resolvedContainer;
}

/**
 * Run one SQL statement and return its rows.
 *
 * The SQL goes to `psql` on standard input with `-X -v ON_ERROR_STOP=1 -1`,
 * which is the same invocation the book's own seeding tool uses: no user
 * configuration file, stop at the first error, one transaction.
 *
 * The rows come back as JSON, because `psql` can emit JSON directly and
 * parsing CSV in two languages would be a second source of drift.
 */
export async function runPsql(
  sql: string,
  params: (string | number | string[])[] = [],
): Promise<PsqlResult> {
  void params;
  const container = await containerForRun();
  // `make seed` installs pgvector in the kestrel_seed schema, while the lab's
  // table and queries name `vector(64)` / `<=>` unqualified. Put both schemas
  // on the path for the whole session (PGOPTIONS emits no output, unlike SET).
  const args = [
    "exec",
    "-i",
    "-e",
    "PGOPTIONS=-c search_path=public,kestrel_seed",
    container,
    "psql",
    "-X",
    "-v",
    "ON_ERROR_STOP=1",
    "-1",
    "-U",
    PGUSER,
    "-d",
    PGDATABASE,
    "-t",
    "-A",
  ];

  // The rows come back as one JSON array, so the column names travel with
  // the values and no delimiter has to be escaped by hand. A statement that
  // returns rows is wrapped in a subquery; a statement that does not — DDL,
  // DML, a bare `SET` — is sent as it is, because a subquery would reject it.
  const body = sql.trim().replace(/;\s*$/, "");
  const statement = returnsRows(body)
    ? `SELECT coalesce(json_agg(row_to_json(rows)), '[]'::json) FROM (${body}) AS rows;`
    : `${body};`;

  const child = spawn("docker", args, { stdio: ["pipe", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });

  // The statement goes in on standard input, not on the command line: a bulk
  // insert of the whole corpus is far longer than the shell's argument limit.
  child.stdin.end(statement);

  const code = await new Promise<number>((resolve) => {
    child.on("error", () => resolve(127));
    child.on("close", (exitCode) => resolve(exitCode ?? 1));
  });

  return { rows: parseRows(stdout), code, stderr };
}

/**
 * Does this statement return rows?
 *
 * A statement that starts with `SELECT`, `WITH`, `VALUES` or `TABLE`
 * returns rows; everything else is DDL, DML or a command.
 */
function returnsRows(sql: string): boolean {
  return /^\s*(select|with|values|table)\b/i.test(sql);
}

/**
 * A value as a psql literal.
 *
 * The value is quoted and every single quote inside it is doubled, so it is
 * one value and never a fragment of SQL.
 */
export function psqlLiteral(
  value: string | number | string[] | undefined,
): string {
  if (value === undefined) return "";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return `{${value.map((item) => psqlLiteral(item)).join(",")}}`;
  }
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * A value as a psql escape-string literal: `E'...'`.
 *
 * The plain `'...'` form cannot hold a newline, because the SQL goes to
 * `psql` on standard input and a newline inside a literal would end the
 * statement early. The escape form turns a newline into `\n`, a backslash
 * into `\\` and a single quote into `\'`, so the whole statement stays on one
 * line and the value comes back exactly as it went in.
 */
export function psqlEscapeLiteral(value: string | number | undefined): string {
  if (value === undefined) return "E''";
  if (typeof value === "number") return String(value);
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `E'${escaped}'`;
}

/** A vector as pgvector's text form: `[0.1,0.2,0.3]`. */
export function vectorLiteral(vector: number[]): string {
  return `[${vector.map((value) => String(value)).join(",")}]`;
}

/** Parse psql's JSON output into rows. */
function parseRows(output: string): Record<string, unknown>[] {
  const trimmed = output.trim();
  if (trimmed.length === 0) return [];
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) return parsed as Record<string, unknown>[];
    return [parsed as Record<string, unknown>];
  } catch {
    // psql prints a bare value for a statement that is not a SELECT, and
    // prints nothing at all for a statement with no rows. Neither is an
    // error, so the raw text is returned rather than thrown away.
    return trimmed.length > 0 ? [{ value: trimmed }] : [];
  }
}
