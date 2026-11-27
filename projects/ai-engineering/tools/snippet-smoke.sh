#!/usr/bin/env bash
# Run the shell/config commands listed in docs/code-check/smoke/*.txt.
#
# Commands run in a FRESH local clone of the repository at HEAD, with API keys
# removed from the environment and a per-command timeout.  A command marked
# "needs: docker" is skipped with a clear message when `docker info` fails.
#
# Usage: tools/snippet-smoke.sh [--no-install] [file.txt ...]
#   --no-install  skip the one-off offline pnpm/uv install in the clone
# Environment: SMOKE_TIMEOUT (seconds, default 300).
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BOOK_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$BOOK_ROOT/../.." && pwd)"
SMOKE_DIR="$BOOK_ROOT/docs/code-check/smoke"
TIMEOUT_SECS="${SMOKE_TIMEOUT:-300}"
DO_INSTALL=1

usage() {
  sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
}

files=()
for arg in "$@"; do
  case "$arg" in
    -h|--help) usage ;;
    --no-install) DO_INSTALL=0 ;;
    *) files+=("$arg") ;;
  esac
done
if [ "${#files[@]}" -eq 0 ]; then
  # sample.txt first, then the five area files in chapter order.
  [ -f "$SMOKE_DIR/sample.txt" ] && files+=("$SMOKE_DIR/sample.txt")
  for name in chapters-01-09 chapters-10-15 chapters-16-24 chapters-25-37 chapters-38-43-and-extras; do
    [ -f "$SMOKE_DIR/$name.txt" ] && files+=("$SMOKE_DIR/$name.txt")
  done
  # Pick up any other area file.
  for path in "$SMOKE_DIR"/*.txt; do
    [ -e "$path" ] || continue
    case "$(basename "$path")" in
      sample.txt|chapters-01-09.txt|chapters-10-15.txt|chapters-16-24.txt|chapters-25-37.txt|chapters-38-43-and-extras.txt) ;;
      *) files+=("$path") ;;
    esac
  done
fi

# The book pins its Node version in .nvmrc.  Commands run with `bash -c`
# inherit this process's Node, so an older caller (e.g. v24) would fail
# dozens of commands for an environmental reason.  Activate the pinned
# version through nvm when available; otherwise stop with one clear line.
version_ge() { # $1 >= $2, compared numeric segment by numeric segment
  local a="${1#v}" b="${2#v}" i x y
  local IFS=.
  local -a av=($a) bv=($b)
  for i in 0 1 2; do
    x="${av[$i]:-0}"; y="${bv[$i]:-0}"
    x="${x//[^0-9]/}"; y="${y//[^0-9]/}"
    x="${x:-0}"; y="${y:-0}"
    [ "$x" -gt "$y" ] && return 0
    [ "$x" -lt "$y" ] && return 1
  done
  return 0
}

node_required="$(tr -d '[:space:]' <"$BOOK_ROOT/.nvmrc" 2>/dev/null || true)"
node_actual="$(node --version 2>/dev/null || true)"
if [ -n "$node_required" ] && ! version_ge "$node_actual" "$node_required"; then
  nvm_sh="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  if [ -f "$nvm_sh" ]; then
    echo "Smoke: node $node_actual is older than .nvmrc ($node_required); activating via nvm"
    set +u
    if . "$nvm_sh" && nvm use "$node_required" >/dev/null 2>&1; then :; fi
    set -u
    node_actual="$(node --version 2>/dev/null || true)"
  fi
  if ! version_ge "$node_actual" "$node_required"; then
    echo "FATAL: node ${node_actual:-not found} is older than .nvmrc ($node_required); install Node $node_required (see run-the-code.html#install)" >&2
    exit 1
  fi
fi
echo "Smoke: node $node_actual (requires >= $node_required from .nvmrc)"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/cinv-smoke.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
CLONE="$TMP/repo"
OUT="$TMP/last.out"
: >"$OUT"

echo "Smoke: cloning $REPO_ROOT at HEAD into a fresh temporary clone"
if ! git clone --local --no-hardlinks "$REPO_ROOT" "$CLONE" >"$TMP/clone.log" 2>&1; then
  echo "FATAL: git clone failed"; tail -20 "$TMP/clone.log"; exit 1
fi
HEAD_SHA="$(git -C "$CLONE" rev-parse --short HEAD)"
echo "Smoke: HEAD $HEAD_SHA; offline (API keys unset); timeout ${TIMEOUT_SECS}s per command"

if [ "$DO_INSTALL" -eq 1 ]; then
  echo "Smoke: offline install in the clone (pnpm + uv)"
  if ! (cd "$CLONE/projects/ai-engineering/code/ts" && pnpm install --frozen-lockfile --offline) \
      >"$TMP/install-ts.log" 2>&1; then
    echo "FATAL: offline pnpm install failed"; tail -20 "$TMP/install-ts.log"; exit 1
  fi
  if ! (cd "$CLONE/projects/ai-engineering/code/py" && uv sync --locked --offline) \
      >"$TMP/install-py.log" 2>&1; then
    echo "FATAL: offline uv sync failed"; tail -20 "$TMP/install-py.log"; exit 1
  fi
fi

ROOT_CWD="$CLONE/projects/ai-engineering"
curdir_rel=""
needs_docker=0
skip_expects=0
context=""
group_context=""
last_cmd=""
files_run=0
total=0
passed=0
failed=0
skipped=0
expects=0
expect_failed=0

# Run one command with a timeout and the API keys removed.  Uses coreutils
# `timeout` when present and a portable background watchdog otherwise.
run_one() {
  local cmd="$1" cwd="$2"
  : >"$OUT"
  if command -v timeout >/dev/null 2>&1; then
    (cd "$cwd" && env -u ANTHROPIC_API_KEY -u OPENAI_API_KEY -u GOOGLE_API_KEY \
        -u GEMINI_API_KEY CI=1 npm_config_offline=true UV_OFFLINE=1 \
        timeout "$TIMEOUT_SECS" bash -c "$cmd") >>"$OUT" 2>&1
    return $?
  fi
  (cd "$cwd" && env -u ANTHROPIC_API_KEY -u OPENAI_API_KEY -u GOOGLE_API_KEY \
      -u GEMINI_API_KEY CI=1 npm_config_offline=true UV_OFFLINE=1 \
      bash -c "$cmd") >>"$OUT" 2>&1 &
  local pid=$! elapsed=0
  while kill -0 "$pid" 2>/dev/null && [ "$elapsed" -lt "$TIMEOUT_SECS" ]; do
    sleep 1; elapsed=$((elapsed + 1))
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -9 "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; return 124
  fi
  wait "$pid"
}

docker_ok() { docker info >/dev/null 2>&1; }

for smoke_file in "${files[@]}"; do
  [ -f "$smoke_file" ] || { echo "FAIL: no such smoke file: $smoke_file"; failed=$((failed+1)); continue; }
  files_run=$((files_run + 1))
  echo ""
  echo "== $(basename "$smoke_file") =="
  curdir_rel=""
  needs_docker=0
  skip_expects=0
  context=""
  group_context=""
  while IFS= read -r raw || [ -n "$raw" ]; do
    line="${raw%$'\r'}"
    trimmed="$(printf '%s' "$line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    [ -n "$trimmed" ] || continue
    case "$trimmed" in
      \#*)
        [ -z "$context" ] && context="$trimmed"
        ;;
      needs:[[:space:]]*docker*)
        needs_docker=1
        ;;
      cd\ *)
        curdir_rel="${trimmed#cd }"
        curdir_rel="${curdir_rel%"${curdir_rel##*[![:space:]]}"}"
        case "$curdir_rel" in
          /*) echo "FAIL: absolute cd in $smoke_file: $curdir_rel"; failed=$((failed+1)) ;;
        esac
        ;;
      expect:\ *)
        needle="${trimmed#expect:}"
        needle="${needle#"${needle%%[![:space:]]*}"}"
        expects=$((expects + 1))
        if [ "$skip_expects" -eq 1 ]; then
          echo "  expect SKIP (command skipped: needs: docker): $needle"
          skip_expects=0
        elif [ -z "$last_cmd" ]; then
          echo "  FAIL: expect without a preceding command: $needle"
          expect_failed=$((expect_failed + 1))
        elif grep -Fq -- "$needle" "$OUT"; then
          echo "  expect OK: $needle"
        else
          echo "  FAIL: expected '$needle' missing from output of: $last_cmd"
          sed -n '1,12p' "$OUT" | sed 's/^/      | /'
          expect_failed=$((expect_failed + 1))
        fi
        ;;
      *)
        total=$((total + 1))
        if [ -n "$context" ]; then group_context="$context"; fi
        label="${context:-$group_context}"
        context=""
        [ -n "$curdir_rel" ] && label="$label (cd $curdir_rel)"
        if [ "$needs_docker" -eq 1 ] && ! docker_ok; then
          echo "  SKIP (needs: docker, docker info failed): $trimmed [$label]"
          skipped=$((skipped + 1))
          skip_expects=1
          needs_docker=0
          continue
        fi
        needs_docker=0
        skip_expects=0
        cwd="$ROOT_CWD"
        if [ -n "$curdir_rel" ]; then
          if [ -d "$ROOT_CWD/$curdir_rel" ]; then
            cwd="$ROOT_CWD/$curdir_rel"
          else
            echo "  FAIL: cd directory missing: $curdir_rel"
            failed=$((failed + 1))
            continue
          fi
        fi
        last_cmd="$trimmed"
        echo "  RUN: $trimmed [$label]"
        if run_one "$trimmed" "$cwd"; then
          echo "  PASS"
          passed=$((passed + 1))
        else
          status=$?
          echo "  FAIL (exit $status): $trimmed"
          tail -20 "$OUT" | sed 's/^/      | /'
          failed=$((failed + 1))
        fi
        ;;
    esac
  done <"$smoke_file"
done

echo ""
echo "Smoke summary (HEAD $HEAD_SHA): $files_run files, $total commands, "
echo "  passed $passed, failed $failed, skipped $skipped, "
echo "  expects $expects, expect failures $expect_failed"
if [ "$failed" -gt 0 ] || [ "$expect_failed" -gt 0 ]; then
  echo "SMOKE FAILED"
  exit 1
fi
echo "SMOKE PASSED"
