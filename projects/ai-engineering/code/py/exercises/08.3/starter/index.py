from typing import Literal, TypedDict

Effort = Literal["none", "low", "medium", "high"]


class Stats(TypedDict):
    trials: int
    successes: int


class EffortLearner:
    """An effort router that learns from past results: a simple bandit that
    keeps a success count for each (task category, effort level) pair.

    __init__(efforts, target, min_trials): efforts are cheapest first, for
      example ["low", "medium", "high"]; target is the success rate a level
      must reach; min_trials is how many trials a level needs before its rate
      is trusted. Raise ValueError (the wording is yours) when efforts is
      empty, repeats a level or holds a value other than "none", "low",
      "medium" or "high"; when target is not a number with 0 < target <= 1;
      or when min_trials is not a positive integer (a bool is not one).
    record(category, effort, success): add one trial (and one success if
      success is True). Raise ValueError for an effort not in `efforts`.
    stats(category, effort): the counts so far; {"trials": 0, "successes": 0}
      for a pair never recorded. Raise ValueError for an effort not in
      `efforts`.
    choose(category): walk `efforts` in order (cheapest first).
      - A level with fewer than min_trials trials is returned at once (explore).
      - A level whose success rate (successes / trials) is at least target is
        returned at once (the cheapest level that is good enough).
      - If no level was returned, return the level with the highest success
        rate; on a tie, the earlier (cheaper) one.
    Categories are independent of each other.
    """

    def __init__(self, efforts: list[Effort], target: float, min_trials: int) -> None:
        raise NotImplementedError("Implement EffortLearner")

    def record(self, category: str, effort: Effort, success: bool) -> None:
        raise NotImplementedError("Implement record")

    def stats(self, category: str, effort: Effort) -> Stats:
        raise NotImplementedError("Implement stats")

    def choose(self, category: str) -> Effort:
        raise NotImplementedError("Implement choose")
