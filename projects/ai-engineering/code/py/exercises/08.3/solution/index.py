from typing import Literal, TypedDict, cast

Effort = Literal["none", "low", "medium", "high"]


LEVELS: set[str] = {"none", "low", "medium", "high"}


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
        if (
            not efforts
            or len(set(efforts)) != len(efforts)
            or not set(efforts) <= LEVELS
        ):
            raise ValueError("efforts must be distinct levels: none, low, medium, high")
        rate, trials = cast(object, target), cast(object, min_trials)
        if (
            isinstance(rate, bool)
            or not isinstance(rate, int | float)
            or not 0 < rate <= 1
        ):
            raise ValueError("target must be a number above 0 and at most 1")
        if isinstance(trials, bool) or not isinstance(trials, int) or trials < 1:
            raise ValueError("min_trials must be a positive integer")
        self._efforts = list(efforts)
        self._target = target
        self._min_trials = min_trials
        self._counts: dict[tuple[str, Effort], Stats] = {}

    def _check(self, effort: Effort) -> None:
        if effort not in self._efforts:
            raise ValueError(f"effort {effort!r} is not one of this learner's levels")

    def record(self, category: str, effort: Effort, success: bool) -> None:
        self._check(effort)
        old = self._counts.get((category, effort), {"trials": 0, "successes": 0})
        self._counts[(category, effort)] = {
            "trials": old["trials"] + 1,
            "successes": old["successes"] + (1 if success else 0),
        }

    def stats(self, category: str, effort: Effort) -> Stats:
        self._check(effort)
        found = self._counts.get((category, effort))
        if found is None:
            return {"trials": 0, "successes": 0}
        return {"trials": found["trials"], "successes": found["successes"]}

    # region choose
    def choose(self, category: str) -> Effort:
        best, best_rate = self._efforts[0], -1.0
        for effort in self._efforts:
            counts = self.stats(category, effort)
            if counts["trials"] < self._min_trials:
                return effort  # explore
            rate = counts["successes"] / counts["trials"]
            if rate >= self._target:
                return effort  # cheapest good-enough level
            if rate > best_rate:
                best, best_rate = effort, rate
        return best  # nothing reached the target: the best rate seen

    # endregion choose
