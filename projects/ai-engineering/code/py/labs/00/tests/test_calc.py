from typing import Protocol, cast

from bookrun.target import load


class Calc(Protocol):
    def add(self, a: int, b: int) -> int: ...


add = cast(Calc, load("calc")).add


def test_adds_two_numbers() -> None:
    assert add(2, 3) == 5
