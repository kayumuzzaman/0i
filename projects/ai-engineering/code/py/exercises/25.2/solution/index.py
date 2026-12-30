"""Exercise 25.2 Solution: Bounding-Box Validator."""

from __future__ import annotations

from typing import Any


def verify_bounding_box(bbox: list[Any] | tuple[Any, ...], max_coord: int = 1000) -> bool:
    if len(bbox) != 4 or not all(isinstance(v, (int, float)) for v in bbox):
        return False

    ymin, xmin, ymax, xmax = bbox
    if ymin < 0 or xmin < 0 or ymax > max_coord or xmax > max_coord:
        return False

    return ymax > ymin and xmax > xmin
