"""Tests for Exercise 36.1: Token Economics Calculator."""

import pytest

from bookrun.target import load

ex = load("index")


def test_token_economics_calculator_break_even() -> None:
    calc = ex.TokenEconomicsCalculator()
    params = ex.BreakEvenParams(
        human_handling_minutes=10.0,
        human_hourly_rate=40.0,
        avg_input_tokens=1000,
        avg_output_tokens=300,
        fixed_monthly_overhead=200.0,
    )
    result = calc.calculate_break_even(params)
    assert result.break_even_queries == 31
    assert result.unit_savings_per_query == pytest.approx(6.6612, abs=1e-3)
