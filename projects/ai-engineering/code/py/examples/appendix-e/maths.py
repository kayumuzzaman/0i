"""Dependency-free teaching calculations; not a general statistics library."""

import json
import math
from collections.abc import Sequence
from typing import Any


def _vector(xs: Sequence[float]) -> None:
    if not xs or not all(map(math.isfinite, xs)):
        raise ValueError("expected a nonempty finite vector")


def _count(n: int) -> None:
    if type(n) is not int or not 0 <= n <= 2**53 - 1:
        raise ValueError("expected a nonnegative safe count")


# region vectors
def dot(a: Sequence[float], b: Sequence[float]) -> float:
    _vector(a)
    _vector(b)
    if len(a) != len(b):
        raise ValueError("dimension mismatch")
    result = sum(x * y for x, y in zip(a, b, strict=True))
    if not math.isfinite(result):
        raise ValueError("dot product overflow")
    return result


def _unit(a: Sequence[float]) -> list[float]:
    _vector(a)
    scale = max(map(abs, a))
    if scale == 0:
        raise ValueError("zero vector has no direction")
    scaled = [x / scale for x in a]
    norm = math.sqrt(dot(scaled, scaled))
    return [x / norm for x in scaled]


def cosine(a: Sequence[float], b: Sequence[float]) -> float:
    return max(-1, min(1, dot(_unit(a), _unit(b))))


# endregion vectors


# region softmax
def softmax(logits: Sequence[float]) -> list[float]:
    _vector(logits)
    maximum = max(logits)
    weights = [math.exp(x - maximum) for x in logits]
    total = sum(weights)
    return [x / total for x in weights]


def cross_entropy(logits: Sequence[float], target: int) -> float:
    _vector(logits)
    if type(target) is not int or not 0 <= target < len(logits):
        raise ValueError("invalid target index")
    maximum = max(logits)
    # Avoid log(softmax[target]), which can take log(0) after underflow.
    return (maximum - logits[target]) + math.log(
        sum(math.exp(x - maximum) for x in logits)
    )


# endregion softmax


# region wilson
def wilson95(successes: int, n: int) -> tuple[float, float]:
    _count(successes)
    _count(n)
    if n == 0 or successes > n:
        raise ValueError("invalid binomial counts")
    z = 1.959963984540054
    p = successes / n
    denominator = 1 + z * z / n
    center = (p + z * z / (2 * n)) / denominator
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denominator
    return max(0, center - half), min(1, center + half)


# endregion wilson


# region sign
def paired_sign_p(wins: int, losses: int) -> float:
    """Exact two-sided sign test of discordant binary pairs; ties excluded."""
    _count(wins)
    _count(losses)
    n = wins + losses
    if n > 1000:
        raise ValueError("teaching implementation supports at most 1000 discordances")
    if n == 0:
        return 1.0
    term = 2.0**-n
    tail = term
    for j in range(1, min(wins, losses) + 1):
        term *= (n - j + 1) / j
        tail += term
    return min(1, 2 * tail)


# endregion sign


# region pass
def pass_estimates(n: int, c: int, k: int) -> dict[str, float]:
    for value in (n, c, k):
        _count(value)
    if not 1 <= k <= n or c > n:
        raise ValueError("require 1 <= k <= n and 0 <= c <= n")
    log_all, log_none = 0.0, 0.0
    for i in range(k):
        if c >= k:
            log_all += math.log1p(-(n - c) / (n - i))
        if n - c >= k:
            log_none += math.log1p(-c / (n - i))
    return {
        "atLeastOne": 1.0 if n - c < k else -math.expm1(log_none),
        "all": 0.0 if c < k else math.exp(log_all),
    }


# endregion pass


# region metrics
def classification_metrics(
    truth: Sequence[int], predicted: Sequence[int]
) -> dict[str, float | None]:
    if (
        not truth
        or len(truth) != len(predicted)
        or any(type(x) is not int or x not in (0, 1) for x in [*truth, *predicted])
    ):
        raise ValueError("expected equal nonempty binary labels")
    tp = fp = fn = tn = 0
    for y, p in zip(truth, predicted, strict=True):
        if y == 1 and p == 1:
            tp += 1
        elif y == 0 and p == 1:
            fp += 1
        elif y == 1:
            fn += 1
        else:
            tn += 1

    def ratio(a: int, b: int) -> float | None:
        return a / b if b else None

    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "precision": ratio(tp, tp + fp),
        "recall": ratio(tp, tp + fn),
        "f1": ratio(2 * tp, 2 * tp + fp + fn),
        "accuracy": (tp + tn) / len(truth),
    }


# endregion metrics


# region split
def group_split(
    groups: Sequence[str], validation: Sequence[str], test: Sequence[str]
) -> dict[str, list[int]]:
    """Explicit group assignment is inspectable and identical in both languages."""
    v, t, all_groups = set(validation), set(test), set(groups)
    if not groups or v & t or not (v | t) <= all_groups:
        raise ValueError("invalid group assignments")
    result: dict[str, list[int]] = {"train": [], "validation": [], "test": []}
    for i, g in enumerate(groups):
        result["test" if g in t else "validation" if g in v else "train"].append(i)
    if not all(result.values()):
        raise ValueError("empty partition")
    return result


def fit_standardizer(train: Sequence[float]) -> dict[str, float]:
    _vector(train)
    mean = sum(train) / len(train)
    scale = math.sqrt(sum((x - mean) * (x - mean) for x in train) / len(train))
    if not math.isfinite(mean) or not math.isfinite(scale):
        raise ValueError("numeric overflow")
    return {"mean": mean, "scale": scale if scale else 1.0}


def transform(xs: Sequence[float], fit: dict[str, float]) -> list[float]:
    _vector(xs)
    if not all(map(math.isfinite, fit.values())) or fit["scale"] <= 0:
        raise ValueError("invalid fit")
    return [(x - fit["mean"]) / fit["scale"] for x in xs]


# endregion split


# region descent
def descent(rate: float, steps: int) -> list[float]:
    _count(steps)
    if not math.isfinite(rate) or rate <= 0:
        raise ValueError("invalid learning rate")
    weights = [0.0]
    for _ in range(steps):
        w = weights[-1]
        new = w - rate * 2 * (w - 3)  # L(w) = (w - 3)^2
        if not math.isfinite(new):
            raise ValueError("training diverged")
        weights.append(new)
    return weights


# endregion descent


# region logistic
def _sigmoid(z: float) -> float:
    # Two branches keep exp() from overflowing for large |z|.
    if z >= 0:
        return 1 / (1 + math.exp(-z))
    e = math.exp(z)
    return e / (1 + e)


def _log_loss(z: float, y: int) -> float:
    # -log of the probability given to the true label, computed from the score z.
    return max(z, 0) - y * z + math.log1p(math.exp(-abs(z)))


def logistic_fit(
    xs: Sequence[Sequence[float]], ys: Sequence[int], rate: float, steps: int
) -> dict[str, Any]:
    """Batch gradient descent on the mean log loss; returns weights, bias, losses."""
    _count(steps)
    if (
        not xs
        or len(xs) != len(ys)
        or any(len(row) != len(xs[0]) for row in xs)
        or any(type(y) is not int or y not in (0, 1) for y in ys)
        or not math.isfinite(rate)
        or rate <= 0
    ):
        raise ValueError("invalid training data or learning rate")
    for row in xs:
        _vector(row)
    weights, bias = [0.0] * len(xs[0]), 0.0
    losses: list[float] = []
    for step in range(steps + 1):
        scores = [dot(row, weights) + bias for row in xs]
        losses.append(
            sum(_log_loss(z, y) for z, y in zip(scores, ys, strict=True)) / len(ys)
        )
        if step == steps:
            break
        errors = [_sigmoid(z) - y for z, y in zip(scores, ys, strict=True)]  # dLoss/dz
        for j in range(len(weights)):
            weights[j] -= (
                rate
                * sum(e * row[j] for e, row in zip(errors, xs, strict=True))
                / len(ys)
            )
        bias -= rate * sum(errors) / len(ys)
        if not all(map(math.isfinite, [*weights, bias])):
            raise ValueError("training diverged")
    return {"weights": weights, "bias": bias, "losses": losses}


def predict_proba(xs: Sequence[Sequence[float]], fit: dict[str, Any]) -> list[float]:
    return [_sigmoid(dot(row, fit["weights"]) + fit["bias"]) for row in xs]


# endregion logistic


def demo() -> None:
    # region demo
    print("Synthetic arithmetic fixtures; not empirical model results.")
    print(f"dot={dot([1, 2], [3, 4])} cosine={cosine([1, 0], [1, 1]):.6f}")
    print("softmax:", ",".join(f"{x:.6f}" for x in softmax([1000, 1001, 1002])))
    print("cross entropy:", f"{cross_entropy([1000, 1001, 1002], 2):.6f}")
    print("Wilson 8/10:", ",".join(f"{x:.6f}" for x in wilson95(8, 10)))
    print("paired p (9 wins, 1 loss):", f"{paired_sign_p(9, 1):.6f}")
    passes = pass_estimates(10, 8, 2)
    print(f"pass@2={passes['atLeastOne']:.6f} pass^2={passes['all']:.6f}")
    m = classification_metrics([1, 1, 1, 0, 0, 0], [1, 1, 0, 1, 0, 0])

    def show(x: float | None) -> str:
        return "n/a" if x is None else f"{x:.6f}"

    print(f"confusion: tp={m['tp']} fp={m['fp']} fn={m['fn']} tn={m['tn']}")
    print(
        f"precision={show(m['precision'])} recall={show(m['recall'])} f1={show(m['f1'])}"
    )
    print(
        "split:",
        json.dumps(
            group_split(["a", "a", "b", "c", "d"], ["c"], ["d"]), separators=(",", ":")
        ),
    )
    print("train-only scaling:", f"{transform([100], fit_standardizer([1, 3]))[0]:g}")
    print("descent:", ",".join(f"{w:g}" for w in descent(0.25, 3)))
    fit = logistic_fit([[0], [1], [2], [3], [4], [5]], [0, 0, 1, 0, 1, 1], 0.5, 300)
    print("logistic loss:", f"{fit['losses'][0]:.6f} -> {fit['losses'][-1]:.6f}")
    print(
        "logistic p(y=1) at x=0 and x=5:",
        ",".join(f"{p:.6f}" for p in predict_proba([[0], [5]], fit)),
    )
    # endregion demo


if __name__ == "__main__":
    demo()
