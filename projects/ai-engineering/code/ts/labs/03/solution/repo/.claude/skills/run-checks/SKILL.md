---

name: run-checks
description: Runs the Kestrel notes test, lint and type-check commands and reports each result. Use before finishing any change, or when asked whether the repository is green.
---

# Run the checks

1. Run `pnpm test`. If it fails, stop and report the first failing test.
2. Run `pnpm lint`.
3. Run `pnpm typecheck`.
4. Report one line per command: its name, pass or fail, and the first error.

Do not change any file while running this skill.
