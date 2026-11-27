#!/usr/bin/env bash
# Runs once after a Zero Index Codespace for AI Engineering is created. Safe to re-run.
set -euo pipefail

UV_VERSION="0.13.7"

# This script lives at .devcontainer/ai-engineering/post-create.sh in the monorepo.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
cd projects/ai-engineering

export PATH="$HOME/.local/bin:$PATH"

if ! command -v uv >/dev/null 2>&1 || [ "$(uv --version | cut -d' ' -f2)" != "$UV_VERSION" ]; then
  curl -LsSf "https://astral.sh/uv/${UV_VERSION}/install.sh" | sh
fi

uv tool install jupyterlab
deno jupyter --install

(cd code/ts && pnpm install)
(cd code/py && uv sync)
uv sync --project tools
