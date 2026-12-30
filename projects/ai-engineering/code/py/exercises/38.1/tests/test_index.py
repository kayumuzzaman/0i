"""Tests for Exercise 38.1: Dual Index Migration."""

import pytest

from bookrun.target import load

ex = load("index")


def test_tracks_migration_progress_and_forbids_premature_promotion() -> None:
    migrator = ex.DualIndexMigrator()
    migrator.insert("doc-1", [1.0, 0.0], [1.0, 0.0, 0.0])
    migrator.insert("doc-2", [0.0, 1.0])  # missing v2 vector

    p = migrator.progress()
    assert p["totalDocs"] == 2
    assert p["shadowMigrated"] == 1
    assert p["percentage"] == 50.0

    with pytest.raises(RuntimeError, match="Cannot promote shadow"):
        migrator.promote_shadow()

    migrator.migrate_batch([{"docId": "doc-2", "v2Vec": [0.0, 1.0, 0.0]}])
    assert migrator.progress()["percentage"] == 100.0

    migrator.promote_shadow()
    assert migrator.active_model == "v2"


def test_routes_searches_to_promoted_shadow_store() -> None:
    migrator = ex.DualIndexMigrator()
    migrator.insert("doc-1", [0.9, 0.1], [0.1, 0.9, 0.0])
    migrator.insert("doc-2", [0.1, 0.9], [0.9, 0.1, 0.0])

    res_v1 = migrator.search([1.0, 0.0])
    assert res_v1[0] == "doc-1"

    migrator.promote_shadow()
    res_v2 = migrator.search([1.0, 0.0, 0.0])
    assert res_v2[0] == "doc-2"


def test_does_not_count_a_shadow_document_that_the_primary_index_no_longer_has() -> None:
    migrator = ex.DualIndexMigrator()
    migrator.insert("doc-1", [1.0, 0.0], [1.0, 0.0, 0.0])
    migrator.insert("doc-2", [0.0, 1.0])
    migrator.migrate_batch([{"docId": "deleted-doc", "v2Vec": [0.0, 1.0, 0.0]}])

    assert migrator.progress()["shadowMigrated"] == 1
    with pytest.raises(RuntimeError, match="Cannot promote shadow"):
        migrator.promote_shadow()
