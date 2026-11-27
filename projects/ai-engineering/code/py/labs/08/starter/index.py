from typing import Literal, TypedDict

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


def is_correct(answer: str, expected: str) -> bool:
    """Checkpoint 1: compare answers with and without thinking.

    An answer is correct when it equals `expected` after trimming, collapsing
    runs of whitespace to one space, ignoring case and dropping one trailing ".".
    """
    raise NotImplementedError("Implement is_correct")


def answers_differ(questions: list[Question], a: Effort, b: Effort) -> list[str]:
    """Return the ids of questions whose answers at efforts `a` and `b` differ
    under the same normalisation as `is_correct`, in question order."""
    raise NotImplementedError("Implement answers_differ")


def compare_reasoning(
    questions: list[Question], efforts: list[Effort], price: Price
) -> list[EffortSummary]:
    """Checkpoint 2: summarise each effort in `efforts`, in that order.

    Cost is (input tokens × input price + (reasoning + output tokens) × output
    price) / 1,000,000: reasoning tokens are billed as output even when hidden.
    Raise ValueError for an empty question list, an empty effort list, or a
    question with no recording for a requested effort (the wording is yours).
    """
    raise NotImplementedError("Implement compare_reasoning")


def route_effort(task: TaskAnalysis, policy: RoutingPolicy) -> Effort:
    """Checkpoint 3: route a task to an effort level.

    1. Pick the highest level whose threshold the complexity reaches (>=);
       below `thresholds["low"]` the answer is "none".
    2. If steps >= policy["multi_step"], raise the level to at least "medium".
    3. While the level's estimate exceeds max_cost_usd or max_latency_ms, step
       down one level. Equal to a limit fits. If even "none" does not fit, raise.
    Raise ValueError when complexity is not a number from 0 to 1 or steps is not
    a positive integer; a bool is not a step count (the wording is yours).
    """
    raise NotImplementedError("Implement route_effort")
