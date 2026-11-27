import pytest

from bookrun.target import load

weight_bytes = load("index").weight_bytes


def test_uses_the_bits_each_dtype_names():
    assert weight_bytes(8_000_000_000, "fp32") == 32_000_000_000
    assert weight_bytes(8_000_000_000, "fp16") == 16_000_000_000
    assert weight_bytes(8_000_000_000, "q8") == 8_000_000_000
    assert weight_bytes(8_000_000_000, "q4") == 4_000_000_000


def test_rounds_a_partial_byte_up():
    assert weight_bytes(7, "q4") == 4
    assert weight_bytes(1, "q4") == 1
    assert weight_bytes(3, "q8") == 3


def test_rejects_an_unknown_dtype_and_bad_parameter_counts():
    for dtype in ("q2", "", "FP16", "__class__"):
        with pytest.raises(ValueError):
            weight_bytes(10, dtype)
    for n in (0, -1, 0.5, float("nan"), True, "7", 2**53):
        with pytest.raises(ValueError):
            weight_bytes(n, "fp16")


def test_rejects_a_result_beyond_the_safe_range():
    with pytest.raises(ValueError):
        weight_bytes(2**53 - 1, "fp32")
    assert weight_bytes(2**53 - 1, "q8") == 2**53 - 1
