import math
from typing import Literal, TypedDict, cast

# The same shapes as ../recordings.py, repeated so this file stands alone.
Effort = Literal["none", "low", "medium", "high"]


class Recording(TypedDict):
    answer: str
    input_tokens: int
    reasoning_tokens: int  # hidden or summarised, but billed as output
    output_tokens: int  # the visible answer only
    latency_ms: int


class Question(TypedDict):
    id: str
    prompt: str
    expected: str
    complexity: float
    steps: int
    runs: dict[Effort, Recording]


class Price(TypedDict):
    input_per_mtok: float  # USD per million tokens
    output_per_mtok: float


class EffortSummary(TypedDict):
    effort: Effort
    correct: int
    total: int
    accuracy: float  # correct / total
    cost_usd: float  # the whole question set at this effort
    mean_latency_ms: float
    reasoning_tokens: int  # summed over the question set


class TaskAnalysis(TypedDict):
    complexity: float
    steps: int


class Thresholds(TypedDict):
    low: float
    medium: float
    high: float


class Estimate(TypedDict):
    cost_usd: float
    latency_ms: float


class RoutingPolicy(TypedDict):
    thresholds: Thresholds  # the complexity at which each level starts
    multi_step: int  # a task with at least this many steps gets at least "medium"
    max_cost_usd: float  # per request
    max_latency_ms: float  # per request
    estimates: dict[Effort, Estimate]


LADDER: list[Effort] = ["none", "low", "medium", "high"]


# region normalise
def normalise(text: str) -> str:
    flat = " ".join(text.split()).lower()
    return flat.removesuffix(".")


# endregion normalise


def is_correct(answer: str, expected: str) -> bool:
    return normalise(answer) == normalise(expected)


def answers_differ(questions: list[Question], a: Effort, b: Effort) -> list[str]:
    return [
        q["id"]
        for q in questions
        if not is_correct(q["runs"][a]["answer"], q["runs"][b]["answer"])
    ]


# region compare
def compare_reasoning(
    questions: list[Question], efforts: list[Effort], price: Price
) -> list[EffortSummary]:
    if not questions:
        raise ValueError("no questions to compare")
    if not efforts:
        raise ValueError("no effort levels to compare")
    rows: list[EffortSummary] = []
    for effort in efforts:
        correct = cost = latency = reasoning = 0
        for q in questions:
            run = q["runs"].get(effort)
            if run is None:
                raise ValueError(f"{q['id']} has no recording at {effort}")
            if is_correct(run["answer"], q["expected"]):
                correct += 1
            # Reasoning tokens are billed as output, even when you never see them.
            output = run["reasoning_tokens"] + run["output_tokens"]
            cost += (
                run["input_tokens"] * price["input_per_mtok"]
                + output * price["output_per_mtok"]
            )
            latency += run["latency_ms"]
            reasoning += run["reasoning_tokens"]
        total = len(questions)
        rows.append(
            {
                "effort": effort,
                "correct": correct,
                "total": total,
                "accuracy": correct / total,
                "cost_usd": cost / 1_000_000,
                "mean_latency_ms": latency / total,
                "reasoning_tokens": reasoning,
            }
        )
    return rows


# endregion compare


# region route
def route_effort(task: TaskAnalysis, policy: RoutingPolicy) -> Effort:
    complexity = task["complexity"]
    steps = cast(object, task["steps"])  # checked below: callers can pass anything
    if not math.isfinite(complexity) or not 0 <= complexity <= 1:
        raise ValueError("complexity must be a number from 0 to 1")
    if isinstance(steps, bool) or not isinstance(steps, int) or steps < 1:
        raise ValueError("steps must be a positive integer")
    t = policy["thresholds"]
    level = 0  # "none"
    if complexity >= t["low"]:
        level = 1
    if complexity >= t["medium"]:
        level = 2
    if complexity >= t["high"]:
        level = 3
    if steps >= policy["multi_step"]:
        level = max(level, 2)  # multi-step work
    for index in range(level, -1, -1):
        estimate = policy["estimates"][LADDER[index]]
        if (
            estimate["cost_usd"] <= policy["max_cost_usd"]
            and estimate["latency_ms"] <= policy["max_latency_ms"]
        ):
            return LADDER[index]
    raise ValueError("no effort level fits the cost and latency budget")


# endregion route
