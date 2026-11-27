"""Tests for Exercise 33.3: Data Lineage & Deletion Audit Coordinator."""

from bookrun.target import load

ex = load("index")


def test_tracks_objects_and_purges_with_tombstone() -> None:
    coord = ex.DeletionCoordinator()
    coord.register_sink("sql")
    coord.register_sink("vector")
    coord.register_sink("cache")

    coord.record_user_object("u1", "sql", "row_1")
    coord.record_user_object("u1", "sql", "row_2")
    coord.record_user_object("u1", "vector", "emb_1")

    summary = coord.delete_user("u1")
    assert "tombstone_u1" in summary.tombstone_id
    assert summary.purged_by_sink["sql"] == 2
    assert summary.purged_by_sink["vector"] == 1
    assert summary.purged_by_sink["cache"] == 0
