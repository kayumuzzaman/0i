# Snippet smoke files

`tools/snippet-smoke.sh` runs the commands in every `*.txt` file in this
directory against a **fresh local clone of the repository at HEAD**. The clone
is offline: API keys are removed from the environment, `UV_OFFLINE=1` and
`npm_config_offline=true` are set, and the one-off dependency installs use
`pnpm install --frozen-lockfile --offline` and `uv sync --locked --offline`.
Every command has a timeout (`SMOKE_TIMEOUT`, default 300 seconds). Before doing any work the runner checks `node --version` against the book's `.nvmrc`; if the caller's Node is older it activates the pinned version through nvm (`$NVM_DIR/nvm.sh`) when available, and otherwise stops with a one-line pointer to `run-the-code.html#install`. Commands then run with that Node and their real failures are still reported.

Run from anywhere:

```sh
projects/ai-engineering/tools/snippet-smoke.sh
SMOKE_TIMEOUT=120 projects/ai-engineering/tools/snippet-smoke.sh
projects/ai-engineering/tools/snippet-smoke.sh --no-install   # deps already in the clone cache
```

## File format

One file per chapter range: `chapters-01-09.txt`, `chapters-10-15.txt`, `chapters-16-24.txt`, `chapters-25-37.txt` and `chapters-38-43-and-extras.txt` (chapters 38-43, the capstone, the part projects and the appendices). `sample.txt` is a working
example and always runs first. Each line is one of:

| Line | Meaning |
|---|---|
| `# chapters/07-calling-models.html#streaming` | Comment: provenance of the commands that follow (page#anchor). Ignored by the runner except as a label in the log. |
| `cd code/ts` | Change the working directory, **relative to `projects/ai-engineering`** in the clone. Persists until the next `cd`. Absolute paths are rejected. |
| `pnpm ex 02.1` | A command, run with `bash -c`, offline, with a timeout. Its combined output is captured for the following `expect:` lines. |
| `expect: accuracy 0.95` | Assert the previous command's output contains this exact substring (`grep -F`). Several `expect:` lines may follow one command. |
| `needs: docker` | Directive: mark the **next** command as requiring Docker. If `docker info` fails, that command and its `expect:` lines are skipped with a visible message. |
| *(blank)* | Ignored. |

The runner prints each command with its provenance, its PASS / FAIL / SKIP
result and each `expect:` result. On failure it prints the tail of the
command output. The summary counts files, commands, passes, failures, skips
and expect failures; any failure makes the script exit non-zero.

## Writing an area file

Take the shell and config blocks from `docs/code-check/inventory.md` for your
area, group them by the page section they came from, and add a `# page#anchor`
comment before each group. Use `cd code/ts` / `cd code/py` before language
commands and `cd ..` to return to the book root. Prefer one real assertion per
command (`expect:`) so a silent success cannot pass. Mark `make up`,
`docker compose …` and the Postgres labs with `needs: docker`.

Files are trusted, authored repository content: commands are executed as
written, so do not paste text from untrusted sources into them.
