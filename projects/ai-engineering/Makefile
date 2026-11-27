.PHONY: check sync sync-check stubs test-tools test-ts test-py test-solutions test-solutions-ts test-solutions-py test-site test serve capstone-catch-up

# Copy a reference capstone version into each language's reader working copy: make capstone-catch-up N=3
capstone-catch-up:
	cd code/ts && pnpm capstone-catch-up $(N)
	cd code/py && uv run capstone-catch-up $(N)

check:
	uv run --project tools python tools/book.py check

sync:
	uv run --project tools python tools/book.py sync

sync-check:
	uv run --project tools python tools/book.py sync --check

stubs:
	uv run --project tools python tools/book.py stubs

test-tools:
	uv run --project tools pytest tools/tests -q

test-ts:
	cd code/ts && pnpm test
	$(MAKE) test-solutions-ts

test-py:
	cd code/py && uv run pytest -q
	$(MAKE) test-solutions-py

# Every exercise, lab, part project and capstone version is run against its reference
# solution, discovered from the folders (a project folder such as projects/a-chatbot is
# project A; a capstone tests folder such as capstone/tests/v3 is capstone 3).
test-solutions-ts:
	cd code/ts && for d in exercises/*/; do pnpm -s ex "$$(basename $$d)" --solution || exit 1; done
	cd code/ts && for d in labs/*/; do pnpm -s lab "$$(basename $$d)" --solution || exit 1; done
	cd code/ts && for d in projects/[a-h]-*/; do pnpm -s project "$$(basename $$d | cut -c1 | tr a-h A-H)" --solution || exit 1; done
	cd code/ts && for d in capstone/tests/v*/; do pnpm -s capstone "$$(basename $$d | cut -c2-)" --solution || exit 1; done

test-solutions-py:
	cd code/py && for d in exercises/*/; do uv run ex "$$(basename $$d)" --solution || exit 1; done
	cd code/py && for d in labs/*/; do uv run lab "$$(basename $$d)" --solution || exit 1; done
	cd code/py && for d in projects/[a-h]-*/; do uv run project "$$(basename $$d | cut -c1 | tr a-h A-H)" --solution || exit 1; done
	cd code/py && for d in capstone/tests/v*/; do uv run capstone "$$(basename $$d | cut -c2-)" --solution || exit 1; done

test-solutions: test-solutions-ts test-solutions-py

test-site:
	cd tools/site-tests && pnpm test

test: test-tools test-ts test-py test-site

serve:
	@echo "http://localhost:8000/ai-engineering/"
	python3 -m http.server 8000 --bind 127.0.0.1 --directory ..

.PHONY: up seed seed-check precompute

# The pinned image must already be available; these targets never pull it.
up:
	uv run --offline --locked --project tools python tools/kestrel.py preflight
	docker compose --project-directory "$(CURDIR)" -f "$(CURDIR)/compose.yaml" up --detach --wait --wait-timeout 60 --pull never postgres

seed:
	uv run --offline --locked --project tools python tools/kestrel.py generate --mode starter
	uv run --offline --locked --project tools python tools/kestrel.py check --mode starter
	uv run --offline --locked --project tools python tools/kestrel.py seed

# No Docker daemon, database connection, model or network needed.
# It checks the bounded M2 starter and the full M4 labelled dataset.
seed-check:
	uv run --offline --locked --project tools python tools/kestrel.py check --mode starter
	uv run --offline --locked --project tools python tools/kestrel.py check --mode full

# Precompute data for the Chapters 6-9 and 12-14 playgrounds.
# Offline: writes authored EXAMPLE data. LIVE=1 is refused where a script accepts it
# (no live collector; real data postponed). embedding-vectors needs numpy, named
# on the command line rather than pinned in tools/pyproject.toml.
precompute:
	uv run --project tools python tools/precompute/model-landscape.py
	uv run --project tools python tools/precompute/effort-benchmarks.py
	uv run --project tools python tools/precompute/browser-model.py
	uv run --project tools python tools/precompute/ch12-corpus-vectors.py
	uv run --project tools python tools/precompute/chapter14-retrieval.py
	uv run --with numpy --project tools python tools/precompute/embedding-vectors.py
	uv run --project tools python tools/precompute/hnsw-index.py
