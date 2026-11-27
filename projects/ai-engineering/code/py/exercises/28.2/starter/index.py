"""Exercise 28.2: PagedAttention Block Table Mapper.

Starter template.
"""

from __future__ import annotations


class PagedBlockMapper:
    def __init__(self, block_size: int = 16, _total_blocks: int = 32) -> None:
        self.block_size = block_size

    def get_free_block_count(self) -> int:
        return 0

    def allocate_sequence(self, _seq_id: str, _initial_tokens: int) -> list[int]:
        return []

    def append_token(self, _seq_id: str, _current_token_count: int) -> dict[str, int]:
        return {"physicalBlockId": -1, "blockOffset": -1, "physical_block_id": -1, "block_offset": -1}

    def map_token_to_physical(self, _seq_id: str, _token_index: int) -> dict[str, int]:
        return {"physicalBlockId": -1, "blockOffset": -1, "physical_block_id": -1, "block_offset": -1}

    def release_sequence(self, _seq_id: str) -> int:
        return 0

    getFreeBlockCount = get_free_block_count
    allocateSequence = allocate_sequence
    appendToken = append_token
    mapTokenToPhysical = map_token_to_physical
    releaseSequence = release_sequence
