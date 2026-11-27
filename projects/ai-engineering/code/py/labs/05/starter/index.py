from typing import TypedDict


class Completion(TypedDict):
    text: str
    reason: str


class Summary(TypedDict):
    runs: int
    completed: int
    unique: int
    meanWords: float


def summarize(rows: list[Completion]) -> Summary:
    # 1. Count trials; select nonblank stop responses.
    # 2. Normalize whitespace, not case; count distinct complete texts.
    # 3. Average whitespace-delimited words in complete responses only.
    # Contract: an empty `rows` list raises ValueError (the message wording is yours).
    raise NotImplementedError("Implement lab 05 summarize")
