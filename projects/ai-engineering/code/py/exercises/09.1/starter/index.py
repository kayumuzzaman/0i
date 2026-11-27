SAFE = 2**53 - 1


def weight_bytes(params: int, dtype: str) -> int:
    """Bytes needed to store the weights of a model with `params` parameters at the given dtype,
    ignoring everything else a real file holds (scales, unquantised layers, tokenizer).

    This starter works for fp16, which stores 16 bits (2 bytes) per parameter, but it uses 2 bytes for
    every dtype. YOUR CHANGE: use the bits each dtype names: "fp32" is 32 bits, "fp16" is 16, "q8" is 8
    and "q4" is 4. A result that is not a whole number of bytes rounds up (7 parameters at q4 need 4 bytes).

    Contract (the tests check exactly this): raise ValueError for an unknown dtype, for `params` that is
    not a positive int up to 2**53 - 1 (a bool is not a count), and for a result above 2**53 - 1.
    """
    if type(params) is not int or not 0 < params <= SAFE:
        raise ValueError("params must be a positive int up to 2**53 - 1")
    size = params * 2
    if size > SAFE:
        raise ValueError("size overflow")
    return size
