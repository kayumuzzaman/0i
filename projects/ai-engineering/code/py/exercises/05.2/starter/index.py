from collections.abc import Callable
from typing import TypedDict


class Completion(TypedDict):
    text: str
    reason: str


class Answer(TypedDict):
    answer: str
    sources: list[str]


def recover(
    complete: Callable[[int], Completion], initial: int, ceiling: int
) -> Answer:
    """Return a validated answer, regenerating at most once after a length stop.

    Contract (the tests check exactly this):
    - Raise ValueError for: invalid limits, any reason other than stop or length,
      malformed JSON, and a schema violation.
    - When the budget is exhausted (a second length stop, or length at the ceiling),
      raise ValueError whose message contains the word "truncated".
    - An exception raised by `complete` propagates unchanged and is never retried.
    """
    # TODO: reason before parsing; regenerate once on length only; validate schema.
    raise NotImplementedError("Implement exercise 05.2")
