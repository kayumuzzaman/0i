"""Exercise 25.1 Solution: vision token calculator (tile-based example).

EXAMPLE (checked 24 Nov 2026): the 85-base / 170-per-tile rule applies to the
gpt-4o / gpt-4.1 family with detail high or auto. OpenAI's guide resizes before
counting tiles: fit inside 2048x2048, then (if the shortest side still exceeds
768px) scale it to 768 and round down the other side. Newer models use 32px
patches with per-model multipliers instead, so this is not a universal price.
"""

from __future__ import annotations

import math
from typing import Literal

MAX_DIMENSION = 2048
SHORTEST_SIDE = 768
TILE_SIZE = 512
BASE_TOKENS = 85
TILE_TOKENS = 170


def _resized_dimensions(width: int, height: int) -> tuple[int, int]:
    if width <= 0 or height <= 0:
        raise ValueError("Image dimensions must be positive")

    scale = min(1.0, MAX_DIMENSION / width, MAX_DIMENSION / height)
    w = max(1, math.floor(width * scale))
    h = max(1, math.floor(height * scale))

    shortest = min(w, h)
    if shortest > SHORTEST_SIDE:
        factor = SHORTEST_SIDE / shortest
        if w <= h:
            w, h = SHORTEST_SIDE, max(1, math.floor(h * factor))
        else:
            w, h = max(1, math.floor(w * factor)), SHORTEST_SIDE
    return w, h


def calculate_image_tokens(width: int, height: int, detail: Literal["low", "high"]) -> int:
    if detail == "low":
        return BASE_TOKENS

    w, h = _resized_dimensions(width, height)
    tiles = math.ceil(w / TILE_SIZE) * math.ceil(h / TILE_SIZE)
    return BASE_TOKENS + tiles * TILE_TOKENS
