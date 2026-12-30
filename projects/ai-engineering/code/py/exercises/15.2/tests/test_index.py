"""Exercise 15.2's tests. The TypeScript twin is in
``code/ts/exercises/15.2/tests/``."""

from __future__ import annotations

from typing import TypedDict

import pytest

from bookrun.target import load

module = load("index")
migrateIndex = module.migrateIndex


class MigrationEntry(TypedDict):
    """One entry of an index that can be migrated."""

    id: str
    vector: list[float]
    tenantId: str
    accessGroups: list[str]


class MigrationIndex(TypedDict):
    """One index, in the shape ``migrateIndex`` moves between."""

    name: str
    embeddingModel: str
    entries: list[MigrationEntry]


# migrateIndex only copies vectors. The batch job has already re-embedded the
# documents with the new model, so both indexes below name that one model.
def make_index(name: str, embedding_model: str, count: int) -> MigrationIndex:
    return {
        "name": name,
        "embeddingModel": embedding_model,
        "entries": [
            {
                "id": f"KES-DOC-{i + 1:03d}",
                "vector": [i, 0, 0],
                "tenantId": "kestrel-platform",
                "accessGroups": ["engineering"],
            }
            for i in range(count)
        ],
    }


def test_moves_every_document_in_batches_and_reports_the_total() -> None:
    source = make_index("kestrel-v1", "pinned-onnx-embedder", 23)
    target = make_index("kestrel-v2", "pinned-onnx-embedder", 0)
    clock = [0]

    def fixed_clock() -> float:
        clock[0] += 3
        return clock[0]

    report = migrateIndex(source, target, {"batchSize": 10, "now": fixed_clock})
    assert report["source"] == "kestrel-v1"
    assert report["target"] == "kestrel-v2"
    assert report["total"] == 23
    assert report["moved"] == 23
    assert report["batches"] == 3
    assert report["cutover"] is True
    assert report["durationMs"] > 0
    assert len(target["entries"]) == 23


def test_leaves_the_source_untouched_the_target_is_a_copy() -> None:
    source = make_index("kestrel-v1", "pinned-onnx-embedder", 5)
    target = make_index("kestrel-v2", "pinned-onnx-embedder", 0)
    migrateIndex(source, target)
    assert len(source["entries"]) == 5
    target["entries"][0]["vector"][0] = 999
    assert source["entries"][0]["vector"][0] == 0


def test_counts_the_batches_correctly_when_the_total_divides_evenly() -> None:
    source = make_index("kestrel-v1", "pinned-onnx-embedder", 20)
    target = make_index("kestrel-v2", "pinned-onnx-embedder", 0)
    report = migrateIndex(source, target, {"batchSize": 5})
    assert report["batches"] == 4


def test_defaults_to_a_batch_size_of_10() -> None:
    source = make_index("kestrel-v1", "pinned-onnx-embedder", 25)
    target = make_index("kestrel-v2", "pinned-onnx-embedder", 0)
    report = migrateIndex(source, target)
    assert report["batches"] == 3


def test_reports_cutover_trivially_for_an_empty_source() -> None:
    source = make_index("kestrel-v1", "pinned-onnx-embedder", 0)
    target = make_index("kestrel-v2", "pinned-onnx-embedder", 0)
    report = migrateIndex(source, target)
    assert report["total"] == 0
    assert report["moved"] == 0
    assert report["cutover"] is True


def test_rejects_a_batch_size_below_1() -> None:
    source = make_index("kestrel-v1", "pinned-onnx-embedder", 3)
    target = make_index("kestrel-v2", "pinned-onnx-embedder", 0)
    with pytest.raises(ValueError, match="batchSize"):
        migrateIndex(source, target, {"batchSize": 0})
