import math

import pytest

from bookrun.target import load

module = load("index")
softmax, distribution, draw = module.softmax, module.distribution, module.draw


def test_stability_and_shift_invariance():
    expected = [0.6652409557748218, 0.24472847105479764, 0.09003057317038046]
    for scores in [[2, 1, 0], [10002, 10001, 10000], [-9998, -9999, -10000]]:
        assert softmax(scores) == pytest.approx(expected, abs=1e-12)
    assert softmax([1e300, 1e300], 1e-200) == [0.5, 0.5]


def test_temperature():
    assert softmax([1, 3, 3], 0) == [0, 1, 0]
    assert softmax([2, 1, 0], 2)[0] < softmax([2, 1, 0], 0.5)[0]


def test_crossing_token_original_indices():
    scores = [math.log(p) for p in [0.1, 0.6, 0.3]]
    assert distribution(scores, 1, 0, 0.8) == pytest.approx([0, 2 / 3, 1 / 3])
    assert distribution(scores, 1, 0, 0.01) == [0, 1, 0]


def test_filter_order_and_ties():
    scores = [math.log(p) for p in [0.4, 0.35, 0.25]]
    assert distribution(scores, 1, 2, 0.5) == [1, 0, 0]
    assert distribution([0, 0, 0], 1, 2, 1) == [0.5, 0.5, 0]
    assert distribution([0, 0], 1, 99, 1) == [0.5, 0.5]


def test_draw_intervals():
    assert draw([0, 0.25, 0.75, 0], 0) == 1
    assert draw([0, 0.25, 0.75, 0], 0.25) == 2
    assert draw([0, 0.25, 0.75, 0], 0.999999) == 2
    counts = [0, 0]
    for i in range(100):
        counts[draw([0.25, 0.75], (i + 0.5) / 100)] += 1
    assert counts == [25, 75]


def test_invalid_domains_and_mutation():
    for scores in [[], [math.nan], [math.inf]]:
        with pytest.raises(ValueError):
            softmax(scores)
    for t in [-1, math.nan, math.inf]:
        with pytest.raises(ValueError):
            softmax([1], t)
    for k in [-1, 1.5]:
        with pytest.raises(ValueError):
            distribution([1], 1, k, 1)
    for p in [0, -1, 1.1, math.nan]:
        with pytest.raises(ValueError):
            distribution([1], 1, 0, p)
    for u in [-1, 1, math.nan]:
        with pytest.raises(ValueError):
            draw([1], u)
    for ps in [[], [0.2], [-1, 2], [math.nan]]:
        with pytest.raises(ValueError):
            draw(ps, 0.5)
    scores = [1, 3, 2]
    distribution(scores, 1, 2, 0.9)
    assert scores == [1, 3, 2]
