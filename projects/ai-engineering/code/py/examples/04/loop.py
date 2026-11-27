"""The next-token loop, with a lookup table standing in for the model.

EXAMPLE scores, written for this chapter. A real model scores every token in its vocabulary
from the whole context; this toy looks only at the last token.
"""

END = "<end>"
VOCABULARY = [" sat", " on", " the", " mat", ".", END]
TABLE = {
    " cat": [2.0, 0.1, 0.3, 0.2, 0.5, -1.0],
    " sat": [-1.0, 2.5, 0.4, 0.1, 0.8, 0.0],
    " on": [-1.0, -1.0, 3.0, 0.5, -0.5, -2.0],
    " the": [0.2, -1.0, -2.0, 2.2, -1.0, -2.0],
    " mat": [-0.5, 0.3, -1.0, -2.0, 2.4, 0.5],
    ".": [-2.0, -2.0, -1.0, -2.0, -2.0, 3.0],
}
MAX_STEPS = 10


def model(context: list[str]) -> list[float]:
    """One score per vocabulary token. Here: a lookup on the last token."""
    return TABLE[context[-1]]


# region loop
tokens = ["The", " cat"]
for step in range(1, MAX_STEPS + 1):
    scores = model(tokens)  # one score for every token in the vocabulary
    best = max(range(len(scores)), key=scores.__getitem__)  # greedy
    nxt = VOCABULARY[best]
    print(f"step {step}: {''.join(tokens)!r} -> {nxt!r} ({scores[best]})")
    if nxt == END:
        break  # the model chose to stop
    tokens.append(nxt)  # the output becomes part of the next input
# endregion loop
print(f"final: {''.join(tokens)!r}")
