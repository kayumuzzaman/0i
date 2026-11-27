"""Chapter 13's recorded examples. The TypeScript twin is in ``code/ts/examples/13/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["search", "hnsw"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "13" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (ROOT / "examples" / "13" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        ROOT.parent / "ts" / "examples" / "13" / f"{name}.txt"
    ).read_text()


def test_the_search_example_names_the_shared_layer_and_the_pgvector_sql() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "13" / "search.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    out = result.stdout
    # The numbers come from the shared retrieval layer, not from a private copy.
    assert "shared/retrieval" in out
    # The corpus the shared layer ships: 40 documents.
    assert "Documents in the corpus: 40" in out
    # The pgvector schema and the query it searches with.
    assert "CREATE EXTENSION IF NOT EXISTS vector;" in out
    assert "USING hnsw (embedding vector_cosine_ops)" in out
    assert "ORDER BY embedding <=> $1::vector" in out
    # The filter runs before the ranking is built.
    assert "Documents kept for the reader" in out


def test_the_hnsw_example_walks_the_layers_from_the_top_down() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "13" / "hnsw.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    out = result.stdout
    assert "shared/retrieval" in out
    # The walk is reported layer by layer, from the top down.
    assert "Layer " in out
    layers = [
        int(line.split()[1].rstrip(":"))
        for line in out.splitlines()
        if line.startswith("  Layer ")
    ]
    assert len(layers) > 1
    for index in range(1, len(layers)):
        assert layers[index] < layers[index - 1]
    # The visited set is reported, and the HNSW search agrees with the exact one.
    assert "visited" in out
    assert "The HNSW search and the exact search agree" in out
