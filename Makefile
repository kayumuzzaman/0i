NODE_BOOKS := system-design authentication-and-security sql-and-nosql

.PHONY: site serve test test-books test-ai check check-labs check-choices

# Build and validate the whole static site.
site:
	node scripts/build-site.mjs
	node scripts/check-site.mjs

check: site

# Prove every hands-on lab: starters fail, solutions pass, mistakes are caught, no chapter is missing.
check-labs:
	node scripts/check-labs.mjs --coverage

# No choice question may give its answer away by being the longest option.
check-choices:
	node scripts/check-choice-lengths.mjs

# Serve from a temp folder with a 0i → public symlink, so the local
# sub-path matches production. Bind to localhost only.
serve:
	@root=$$(mktemp -d); \
	ln -s "$(CURDIR)/public" "$$root/0i"; \
	echo "Serving http://127.0.0.1:8000/0i/ (Ctrl-C to stop)"; \
	trap 'rm -rf "$$root"' EXIT INT TERM; \
	python3 -m http.server 8000 --bind 127.0.0.1 --directory "$$root"

# Every project's own checks.
test: test-books test-ai

test-books: check-choices
	@for slug in $(NODE_BOOKS); do \
	  echo "== $$slug =="; \
	  out=$$(mktemp -d); \
	  (cd projects/$$slug && node build.mjs --out "$$out") || { rm -rf "$$out"; exit 1; }; \
	  rm -rf "$$out"; \
	done

test-ai:
	$(MAKE) -C projects/ai-engineering check sync-check test-tools
	cd projects/ai-engineering/code/ts && pnpm install --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm test
	cd projects/ai-engineering/code/py && uv sync --locked && uv run ruff check . && uv run pyright && uv run pytest -q
