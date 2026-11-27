# Kestrel notes: instructions for coding agents

Kestrel is synthetic; this repository is a Chapter 3 teaching fixture.

## Commands

- Install: `pnpm install --frozen-lockfile`
- Fast tests: `pnpm test` (offline, under 10 seconds; run after every change)
- Lint: `pnpm lint`
- Type-check: `pnpm typecheck`

## Rules

- Never add a dependency that is not already in `pnpm-lock.yaml` without asking.
- Never print, log or commit a secret. Keys come from the environment only.
- Finish only when tests, lint and type-check all pass.
