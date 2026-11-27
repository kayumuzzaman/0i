"""Tests for Exercise 28.2: PagedAttention Block Table Mapper."""

from __future__ import annotations

import pytest

from bookrun.target import load

ex = load("index")


def test_allocates_initial_blocks_and_maps_logical_indices() -> None:
    mapper = ex.PagedBlockMapper(16, 8)
    assert mapper.get_free_block_count() == 8

    # Sequence with 30 tokens needs ceil(30 / 16) = 2 blocks
    blocks = mapper.allocate_sequence("seq_1", 30)
    assert len(blocks) == 2
    assert mapper.get_free_block_count() == 6

    # Token 0 -> Block 0, offset 0
    coord0 = mapper.map_token_to_physical("seq_1", 0)
    assert coord0["physicalBlockId"] == blocks[0]
    assert coord0["blockOffset"] == 0

    # Token 17 -> Block 1, offset 1
    coord17 = mapper.map_token_to_physical("seq_1", 17)
    assert coord17["physicalBlockId"] == blocks[1]
    assert coord17["blockOffset"] == 1


def test_appends_new_tokens_across_block_boundary() -> None:
    mapper = ex.PagedBlockMapper(16, 4)
    mapper.allocate_sequence("seq_2", 16)
    assert mapper.get_free_block_count() == 3

    # Token 16 is at the boundary: requires second block allocation!
    coord16 = mapper.append_token("seq_2", 16)
    assert coord16["physicalBlockId"] == 1
    assert coord16["blockOffset"] == 0
    assert mapper.get_free_block_count() == 2


def test_releases_sequence_and_returns_blocks() -> None:
    mapper = ex.PagedBlockMapper(16, 4)
    mapper.allocate_sequence("seq_3", 32)
    assert mapper.get_free_block_count() == 2

    released = mapper.release_sequence("seq_3")
    assert released == 2
    assert mapper.get_free_block_count() == 4


def test_throws_when_physical_blocks_exhausted() -> None:
    mapper = ex.PagedBlockMapper(16, 1)
    with pytest.raises(RuntimeError):
        mapper.allocate_sequence("overflow", 32)
