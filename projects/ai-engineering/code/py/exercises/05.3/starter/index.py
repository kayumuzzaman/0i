# Contract (the tests check exactly this): every function raises ValueError for invalid
# input (empty or non-finite scores, negative or non-finite temperature, k not a
# nonnegative integer, p outside (0, 1], a bad probability vector, u outside [0, 1)).
# The message wording is yours.
def softmax(scores: list[float], temperature: float = 1) -> list[float]:
    # TODO: stable exponentiation; zero is greedy, ties use first original index.
    raise NotImplementedError("Implement softmax")


def distribution(
    scores: list[float], temperature: float = 1, k: int = 0, p: float = 1
) -> list[float]:
    # TODO: temperature -> top-k -> normalize -> top-p -> normalize.
    raise NotImplementedError("Implement distribution")


def draw(probabilities: list[float], u: float) -> int:
    # TODO: validate a probability vector and u in [0,1), then invert its CDF.
    raise NotImplementedError("Implement draw")
