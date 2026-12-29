"""Exercise 29.2 Solution: calibrate a judge against your own labels.

A person labelled some answers pass or fail, and the judge graded the same
answers. These functions say how far the judge can be trusted, and correct the
judge's raw pass rate on unlabelled answers for its measured errors.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

Verdict = Literal["pass", "fail"]


@dataclass
class Confusion:
    tp: int = 0
    fn: int = 0
    tn: int = 0
    fp: int = 0
    unparsed: int = 0


@dataclass
class Rates:
    agreement: float
    tpr: float
    tnr: float
    kappa: float


def confusion_matrix(rows: list[tuple[Verdict, Verdict | None]]) -> Confusion:
    """rows are (human, judge); "pass" is the positive class; a None judge verdict is unparsed."""
    m = Confusion()
    for human, judge in rows:
        if judge is None:
            m.unparsed += 1
        elif human == "pass":
            if judge == "pass":
                m.tp += 1
            else:
                m.fn += 1
        elif judge == "fail":
            m.tn += 1
        else:
            m.fp += 1
    return m


def rates(m: Confusion) -> Rates:
    """Agreement, TPR, TNR and Cohen's kappa over the parsed verdicts."""
    n = m.tp + m.fn + m.tn + m.fp
    if n == 0:
        raise ValueError("no parsed verdicts to score")
    agreement = (m.tp + m.tn) / n
    human_pass = (m.tp + m.fn) / n
    judge_pass = (m.tp + m.fp) / n
    chance = human_pass * judge_pass + (1 - human_pass) * (1 - judge_pass)
    return Rates(
        agreement=agreement,
        tpr=m.tp / (m.tp + m.fn) if m.tp + m.fn else math.nan,
        tnr=m.tn / (m.tn + m.fp) if m.tn + m.fp else math.nan,
        kappa=1.0 if chance == 1 else (agreement - chance) / (1 - chance),
    )


def corrected_pass_rate(observed: float, tpr: float, tnr: float) -> float:
    """The true pass rate implied by an observed judge pass rate (Rogan-Gladen), clamped to [0, 1]."""
    youden = tpr + tnr - 1
    if not youden > 0:
        raise ValueError("the judge is no better than chance; its pass rate says nothing")
    return min(1.0, max(0.0, (observed + tnr - 1) / youden))
