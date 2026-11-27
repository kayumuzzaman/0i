from typing import Protocol, cast

from bookrun.target import load


class Greet(Protocol):
    def greet(self, name: str) -> str: ...


greet = cast(Greet, load("greet")).greet


def test_greets_by_name() -> None:
    assert greet("Ada") == "Hello, Ada!"
