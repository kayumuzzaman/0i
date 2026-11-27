import copy
import json
import shutil
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
FIXTURES = Path(__file__).resolve().parent / "fixtures"


def make_root(tmp_path: Path, mutate=None, *, drop: str | None = None) -> Path:
    """A book root in tmp_path: the min fixture (optionally mutated) plus the real schema."""
    data = json.loads((FIXTURES / "book_min.json").read_text())
    if mutate:
        mutate(data)
    if drop:
        del data[drop]
    (tmp_path / "data" / "schema").mkdir(parents=True)
    shutil.copy(REPO / "data" / "schema" / "book.schema.json", tmp_path / "data" / "schema")
    (tmp_path / "data" / "book.json").write_text(json.dumps(copy.deepcopy(data)))
    _write_empty_data_files(tmp_path)
    return tmp_path


def _write_empty_data_files(root: Path) -> None:
    """The data files `check` and `sync` require, empty: no facts, no topics, no snapshot nodes."""
    from bookkit.roadmaps import ROADMAPS

    (root / "data" / "facts.json").write_text("{}")
    (root / "data" / "roadmap.json").write_text(json.dumps({"topics": []}))
    raw = root / "data" / "roadmaps" / "raw"
    raw.mkdir(parents=True)
    for slug in ROADMAPS:
        (raw / f"{slug}.json").write_text(json.dumps({"nodes": []}))


@pytest.fixture
def repo() -> Path:
    return REPO


def with_pages(root: Path) -> Path:
    """Create the stub pages a fixture book plans, so `check` has no missing pages."""
    from bookkit.model import load_book
    from bookkit.stubs import create_stubs

    create_stubs(root, load_book(root))
    return root
