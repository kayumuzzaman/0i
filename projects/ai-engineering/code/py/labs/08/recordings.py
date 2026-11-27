"""Lab 08 fixture.

EXAMPLE data: authored to teach the comparison and the router, not recorded from
any model. Token counts, latencies and the price are invented.
"""

from typing import Literal, TypedDict

Effort = Literal["none", "low", "medium", "high"]
EFFORTS: list[Effort] = ["none", "low", "medium", "high"]


class Recording(TypedDict):
    """One recorded answer: what came back at one effort level."""

    answer: str
    input_tokens: int
    reasoning_tokens: int  # hidden or summarised, but billed as output
    output_tokens: int  # the visible answer only
    latency_ms: int


class Question(TypedDict):
    id: str
    prompt: str
    expected: str
    complexity: float  # 0 (trivial) to 1 (hardest), from your own task analysis
    steps: int  # how many dependent steps the task needs
    runs: dict[Effort, Recording]


class Price(TypedDict):
    """EXAMPLE price in USD per million tokens, not any provider's list price."""

    input_per_mtok: float
    output_per_mtok: float


EXAMPLE_PRICE: Price = {"input_per_mtok": 3, "output_per_mtok": 15}

PROVENANCE = (
    "EXAMPLE fixture: authored answers, tokens and latencies, not model measurements"
)


def run(
    answer: str,
    input_tokens: int,
    reasoning_tokens: int,
    output_tokens: int,
    latency_ms: int,
) -> Recording:
    return {
        "answer": answer,
        "input_tokens": input_tokens,
        "reasoning_tokens": reasoning_tokens,
        "output_tokens": output_tokens,
        "latency_ms": latency_ms,
    }


QUESTIONS: list[Question] = [
    {
        "id": "multiply",
        "prompt": "What is 17 × 24? Reply with the number only.",
        "expected": "408",
        "complexity": 0.1,
        "steps": 1,
        "runs": {
            "none": run("408", 40, 0, 4, 400),
            "low": run("408", 40, 60, 4, 700),
            "medium": run("408", 40, 180, 4, 1100),
            "high": run("408", 40, 420, 4, 1900),
        },
    },
    {
        "id": "capital",
        "prompt": "What is the capital of Australia? Reply with the city only.",
        "expected": "Canberra",
        "complexity": 0.05,
        "steps": 1,
        "runs": {
            "none": run("Canberra", 40, 0, 4, 380),
            "low": run("Canberra", 40, 40, 4, 600),
            "medium": run("Canberra", 40, 150, 4, 1000),
            "high": run("Canberra", 40, 360, 4, 1700),
        },
    },
    {
        "id": "decimals",
        "prompt": "Which is larger, 9.11 or 9.9? Reply with the number only.",
        "expected": "9.9",
        "complexity": 0.3,
        "steps": 1,
        "runs": {
            "none": run("9.11", 40, 0, 4, 390),
            "low": run("9.9", 40, 120, 4, 800),
            "medium": run("9.9", 40, 260, 4, 1300),
            "high": run("9.9", 40, 600, 4, 2300),
        },
    },
    {
        "id": "bat-and-ball",
        "prompt": (
            "A bat and a ball cost $1.10 in total. The bat costs $1.00 more than"
            " the ball. How much is the ball, in cents? Reply with the number only."
        ),
        "expected": "5",
        "complexity": 0.45,
        "steps": 2,
        "runs": {
            "none": run("10", 70, 0, 4, 420),
            "low": run("5", 70, 200, 4, 1000),
            "medium": run("5", 70, 450, 4, 1700),
            "high": run("5", 70, 900, 4, 3000),
        },
    },
    {
        "id": "weekdays",
        "prompt": (
            "How many weekdays (Monday to Friday) are there from 1 March 2027 to"
            " 31 March 2027 inclusive? Reply with the number only."
        ),
        "expected": "23",
        "complexity": 0.6,
        "steps": 3,
        "runs": {
            "none": run("22", 60, 0, 4, 410),
            "low": run("21", 60, 300, 4, 1300),
            "medium": run("23", 60, 900, 4, 2600),
            "high": run("23", 60, 1800, 4, 4600),
        },
    },
    {
        "id": "schedule",
        "prompt": (
            "Tasks A, B, C and D take 3, 2, 4 and 1 hours. B needs A finished;"
            " D needs C finished. Two people work in parallel. What is the"
            " shortest total time in hours? Reply with the number only."
        ),
        "expected": "5",
        "complexity": 0.85,
        "steps": 5,
        "runs": {
            "none": run("10", 90, 0, 4, 450),
            "low": run("6", 90, 500, 4, 1700),
            "medium": run("6", 90, 1400, 4, 3500),
            "high": run("5", 90, 3200, 4, 7400),
        },
    },
]
