"""Exercise 25.2 Solution: Provenance Attribution Verifier."""

from __future__ import annotations


def verify_bounding_box(bbox: list[int] | tuple[int, int, int, int], max_coord: int = 1000) -> bool:
    if len(bbox) != 4:
        return False

    ymin, xmin, ymax, xmax = bbox
    if ymin < 0 or xmin < 0 or ymax > max_coord or xmax > max_coord:
        return False

    return ymax > ymin and xmax > xmin
