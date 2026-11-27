"""Running SQL against the local Postgres that ``make up`` starts.

## Why this file shells out to ``docker exec``

The book's stack is deliberately small: no database driver is installed in
either language track, and adding one would change two shared lockfiles that
four other M5 tasks also touch. So the lab talks to Postgres the way the book
already does: ``psql`` runs inside the container, and the SQL goes in on
standard input.

That keeps the dependency graph at zero, works the same in TypeScript and in
Python, and — because ``psql`` is the real client — exercises the real server
rather than a reimplementation of it.

The TypeScript twin is ``code/ts/labs/13/postgres.ts``.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
from typing import Any, TypedDict, cast

#: The container Compose gives the ``postgres`` service in the book's checkout.
DEFAULT_CONTAINER = "ai-engineer-postgres-1"

#: The credentials ``compose.yaml`` sets.
PGUSER = os.environ.get("KESTREL_PG_USER", "ai_engineer")
PGDATABASE = os.environ.get("KESTREL_PG_DATABASE", "ai_engineer")


def resolve_container(env: dict[str, str] | None = None) -> str:
    """The container the lab talks to.

    The container's name is **not** written into this file, because Compose
    derives it from the project name, and the project name is derived from the
    directory the book is checked out in. The book's own checkout gives
    ``ai-engineer-postgres-1``; a worktree gives something else entirely. A
    hard-coded name would make the pgvector checkpoint probe a container that
    does not exist, and the checkpoint would skip — loudly, but for the wrong
    reason — on every machine but the one that wrote the name down.

    So the name is resolved, in this order:

    1. ``KESTREL_PG_CONTAINER``, when it is set. This is the escape hatch for a
       reader whose container has some other name.
    2. The name Compose would give it in the book's own checkout,
       ``ai-engineer-postgres-1``.

    ``env`` is a parameter so the rule can be tested without changing the
    process's own environment.
    """
    source = os.environ if env is None else env
    named = source.get("KESTREL_PG_CONTAINER")
    if named is not None and named.strip():
        return named.strip()
    return DEFAULT_CONTAINER


async def resolve_container_async(
    env: dict[str, str] | None = None,
) -> str | None:
    """The running container that holds the book's Postgres, or ``None``.

    Docker is asked which containers are running with the pgvector image, and
    the one whose name ends in ``-postgres-1`` is taken. When there is exactly
    one such container the choice is unambiguous; when there are several, the
    first in Docker's own order is taken and the caller can override it with
    ``KESTREL_PG_CONTAINER``.

    It returns ``None`` rather than a guess when it finds nothing, so the
    caller can skip loudly instead of probing a container that is not there.
    """
    source = os.environ if env is None else env
    named = source.get("KESTREL_PG_CONTAINER")
    if named is not None and named.strip():
        return named.strip()
    found = await _list_postgres_containers()
    return found[0] if found else None


async def _list_postgres_containers() -> list[str]:
    """The names of the running containers that look like the book's Postgres."""
    output, code = await _run_command(
        "docker",
        ["ps", "--filter", "status=running", "--format", "{{.Names}}"],
    )
    if code != 0:
        return []
    names: list[str] = []
    for line in output.splitlines():
        name = line.strip()
        if name and name.endswith("-postgres-1"):
            names.append(name)
    return names


async def _run_command(command: str, args: list[str]) -> tuple[str, int]:
    """Run a command and collect its standard output and its exit code."""
    try:
        process = await asyncio.create_subprocess_exec(
            command,
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except (FileNotFoundError, OSError):
        return "", 127
    raw, _ = await process.communicate()
    return raw.decode("utf-8", "replace"), process.returncode or 0


#: The container the lab talks to, when nothing has resolved one yet.
CONTAINER = resolve_container()


class PsqlResult(TypedDict):
    """The outcome of one ``psql`` run."""

    rows: list[dict[str, Any]]
    code: int
    stderr: str


def postgres_available() -> bool:
    """Is the local Postgres reachable?

    The checkpoint test that compares the SQL with the in-process search skips
    when this is false, and the skip says why. It never silently passes.
    """
    return run_psql("SELECT 1 AS ok;")["code"] == 0


#: The container the lab talks to, resolved once and remembered.
_resolved_container: str | None = None


def _container_for_run() -> str:
    """The container to run ``psql`` in.

    The environment's ``KESTREL_PG_CONTAINER`` wins. Otherwise the book's own
    container name is tried, and when that container is not running, Docker is
    asked which Postgres containers *are* running and the first one is used.
    This is what makes the lab work in the book's checkout, in a worktree and
    in CI without anyone editing a source file.
    """
    global _resolved_container
    if _resolved_container is not None:
        return _resolved_container
    named = os.environ.get("KESTREL_PG_CONTAINER")
    if named is not None and named.strip():
        _resolved_container = named.strip()
        return _resolved_container
    probe = _run_command_sync(
        "docker",
        [
            "exec",
            "-i",
            DEFAULT_CONTAINER,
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
        ],
    )
    if probe[1] == 0:
        _resolved_container = DEFAULT_CONTAINER
        return _resolved_container
    discovered = _list_postgres_containers_sync()
    _resolved_container = discovered[0] if discovered else DEFAULT_CONTAINER
    return _resolved_container


def _list_postgres_containers_sync() -> list[str]:
    """The names of the running containers that look like the book's Postgres."""
    output, code = _run_command_sync(
        "docker",
        ["ps", "--filter", "status=running", "--format", "{{.Names}}"],
    )
    if code != 0:
        return []
    names: list[str] = []
    for line in output.splitlines():
        name = line.strip()
        if name and name.endswith("-postgres-1"):
            names.append(name)
    return names


def _run_command_sync(command: str, args: list[str]) -> tuple[str, int]:
    """Run a command and collect its standard output and its exit code."""
    try:
        completed = subprocess.run(
            [command, *args],
            capture_output=True,
            text=True,
            check=False,
        )
    except (FileNotFoundError, OSError):
        return "", 127
    return completed.stdout, completed.returncode


def run_psql(
    sql: str,
    params: list[str | int | list[str]] | None = None,
) -> PsqlResult:
    """Run one SQL statement and return its rows.

    The SQL goes to ``psql`` on standard input with ``-X -v ON_ERROR_STOP=1
    -1``, which is the same invocation the book's own seeding tool uses: no
    user configuration file, stop at the first error, one transaction.

    The rows come back as JSON, because ``psql`` can emit JSON directly and
    parsing CSV in two languages would be a second source of drift.
    """
    del params  # The lab's statements carry their own values.
    # `make seed` installs pgvector in the kestrel_seed schema, while the lab's
    # table and queries name ``vector(64)`` / ``<=>`` unqualified. Put both
    # schemas on the path for the session (PGOPTIONS emits no output, unlike SET).
    args = [
        "exec",
        "-i",
        "-e",
        "PGOPTIONS=-c search_path=public,kestrel_seed",
        _container_for_run(),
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
    ]
    # The rows come back as one JSON array, so the column names travel with
    # the values and no delimiter has to be escaped by hand. A statement that
    # returns rows is wrapped in a subquery; a statement that does not — DDL,
    # DML, a bare ``SET`` — is sent as it is, because a subquery would
    # reject it.
    body = sql.strip().rstrip(";").rstrip()
    statement = (
        f"SELECT coalesce(json_agg(row_to_json(rows)), '[]'::json) FROM ({body}) AS rows;"
        if _returns_rows(body)
        else f"{body};"
    )
    try:
        completed = subprocess.run(
            ["docker", *args],
            input=statement,
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        return {"rows": [], "code": 127, "stderr": "docker is not on the PATH"}
    return {
        "rows": _parse_rows(completed.stdout),
        "code": completed.returncode,
        "stderr": completed.stderr,
    }


def _returns_rows(sql: str) -> bool:
    """Does this statement return rows?

    A statement that starts with ``SELECT``, ``WITH``, ``VALUES`` or
    ``TABLE`` returns rows; everything else is DDL, DML or a command.
    """
    return re.match(r"\s*(select|with|values|table)\b", sql, re.IGNORECASE) is not None


def psql_literal(value: str | int | list[str] | None) -> str:
    """A value as a psql literal.

    The value is quoted and every single quote inside it is doubled, so it is
    one value and never a fragment of SQL.
    """
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, list):
        return "{" + ",".join(psql_literal(item) for item in value) + "}"
    return "'" + value.replace("'", "''") + "'"


def psql_escape_literal(value: str | int | None) -> str:
    """A value as a psql escape-string literal: ``E'...'``.

    The plain ``'...'`` form cannot hold a newline, because the SQL goes to
    ``psql`` on standard input and a newline inside a literal would end the
    statement early. The escape form turns a newline into ``\\n``, a backslash
    into ``\\\\`` and a single quote into ``\\'``, so the whole statement stays
    on one line and the value comes back exactly as it went in.
    """
    if value is None:
        return "E''"
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    assert isinstance(value, str)  # narrows past the int/bool branch above
    escaped = (
        value.replace("\\", "\\\\")
        .replace("'", "\\'")
        .replace("\n", "\\n")
        .replace("\r", "\\r")
        .replace("\t", "\\t")
    )
    return f"E'{escaped}'"


def vector_literal(vector: list[float]) -> str:
    """A vector as pgvector's text form: ``[0.1,0.2,0.3]``."""
    return "[" + ",".join(str(value) for value in vector) + "]"


def _parse_rows(output: str) -> list[dict[str, Any]]:
    """Parse psql's JSON output into rows."""
    trimmed = output.strip()
    if not trimmed:
        return []
    try:
        parsed = json.loads(trimmed)
    except json.JSONDecodeError:
        # psql prints a bare value for a statement that is not a SELECT, and
        # prints nothing at all for a statement with no rows. Neither is an
        # error, so the raw text is returned rather than thrown away.
        return [{"value": trimmed}]
    if isinstance(parsed, list):
        return [row for row in cast("list[Any]", parsed) if isinstance(row, dict)]
    return [parsed] if isinstance(parsed, dict) else []
