"""Exercise 36.1 Solution: Token Economics & Break-Even Calculator."""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass
class BreakEvenParams:
    human_handling_minutes: float
    human_hourly_rate: float
    avg_input_tokens: int
    avg_output_tokens: int
    input_price_per_m: float = 2.5
    output_price_per_m: float = 10.0
    fixed_monthly_overhead: float = 250.0


@dataclass
class BreakEvenResult:
    break_even_queries: int
    unit_savings_per_query: float


class TokenEconomicsCalculator:
    def calculate_break_even(self, params: BreakEvenParams) -> BreakEvenResult:
        human_cost_per_query = (params.human_handling_minutes / 60.0) * params.human_hourly_rate
        ai_cost_per_query = (
            params.avg_input_tokens * params.input_price_per_m
            + params.avg_output_tokens * params.output_price_per_m
        ) / 1_000_000.0

        unit_savings = human_cost_per_query - ai_cost_per_query
        if unit_savings <= 0:
            raise ValueError("AI cost exceeds human cost; break-even cannot be reached.")

        break_even_queries = math.ceil(params.fixed_monthly_overhead / unit_savings)
        return BreakEvenResult(
            break_even_queries=break_even_queries,
            unit_savings_per_query=round(unit_savings, 4),
        )
