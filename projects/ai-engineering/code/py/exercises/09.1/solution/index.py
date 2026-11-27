SAFE = 2**53 - 1
BITS = {"fp32": 32, "fp16": 16, "q8": 8, "q4": 4}


def weight_bytes(params: int, dtype: str) -> int:
    if type(params) is not int or not 0 < params <= SAFE:
        raise ValueError("params must be a positive int up to 2**53 - 1")
    if dtype not in BITS:
        raise ValueError(f"unknown dtype {dtype!r}")
    size = -(-params * BITS[dtype] // 8)  # ceiling division
    if size > SAFE:
        raise ValueError("size overflow")
    return size
