"""Exercise 28.2: PagedAttention Block Table Mapper.

Manages logical-to-physical block allocations and maps token indices to block coordinates.
"""

from __future__ import annotations

import math
from typing import TypedDict


class BlockCoordinate(TypedDict):
    physicalBlockId: int
    blockOffset: int
    physical_block_id: int
    block_offset: int


class PagedBlockMapper:
    def __init__(self, block_size: int = 16, total_blocks: int = 32) -> None:
        if block_size <= 0 or total_blocks <= 0:
            raise ValueError("block_size and total_blocks must be positive")
        self.block_size = block_size
        self._free_blocks: list[int] = list(range(total_blocks))
        self._seq_block_tables: dict[str, list[int]] = {}

    def get_free_block_count(self) -> int:
        return len(self._free_blocks)

    def allocate_sequence(self, seq_id: str, initial_tokens: int) -> list[int]:
        if seq_id in self._seq_block_tables:
            raise ValueError(f"Sequence {seq_id} already exists")
        blocks_needed = math.ceil(initial_tokens / self.block_size) or 1
        if len(self._free_blocks) < blocks_needed:
            raise RuntimeError("Out of physical memory blocks (KV cache full)")

        allocated: list[int] = []
        for _ in range(blocks_needed):
            allocated.append(self._free_blocks.pop(0))
        self._seq_block_tables[seq_id] = allocated
        return allocated

    def append_token(self, seq_id: str, current_token_count: int) -> dict[str, int]:
        table = self._seq_block_tables.get(seq_id)
        if table is None:
            raise KeyError(f"Sequence {seq_id} not found")

        logical_block_idx = current_token_count // self.block_size
        block_offset = current_token_count % self.block_size

        if logical_block_idx >= len(table):
            if not self._free_blocks:
                raise RuntimeError("Out of physical memory blocks (KV cache full)")
            table.append(self._free_blocks.pop(0))

        physical_block_id = table[logical_block_idx]
        return {
            "physicalBlockId": physical_block_id,
            "blockOffset": block_offset,
            "physical_block_id": physical_block_id,
            "block_offset": block_offset,
        }

    def map_token_to_physical(self, seq_id: str, token_index: int) -> dict[str, int]:
        table = self._seq_block_tables.get(seq_id)
        if table is None:
            raise KeyError(f"Sequence {seq_id} not found")

        logical_block_idx = token_index // self.block_size
        block_offset = token_index % self.block_size

        if logical_block_idx >= len(table):
            raise IndexError(f"Token index {token_index} exceeds allocated blocks")

        physical_block_id = table[logical_block_idx]
        return {
            "physicalBlockId": physical_block_id,
            "blockOffset": block_offset,
            "physical_block_id": physical_block_id,
            "block_offset": block_offset,
        }

    def release_sequence(self, seq_id: str) -> int:
        table = self._seq_block_tables.pop(seq_id, None)
        if table is None:
            return 0
        count = len(table)
        self._free_blocks.extend(table)
        return count

    # CamelCase aliases for cross-language compatibility
    getFreeBlockCount = get_free_block_count
    allocateSequence = allocate_sequence
    appendToken = append_token
    mapTokenToPhysical = map_token_to_physical
    releaseSequence = release_sequence
