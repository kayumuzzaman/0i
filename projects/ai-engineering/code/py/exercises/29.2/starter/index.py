"""Exercise 29.2 Starter: calibrate a judge against your own labels.

A person labelled some answers pass or fail, and the judge graded the same
answers. These functions say how far the judge can be trusted, and correct the
judge's raw pass rate on unlabelled answers for its measured errors.
"""

from __future__ import annotations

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
    # TODO: count true positives, false negatives, true negatives, false positives and unparsed replies.
    return Confusion()


def rates(m: Confusion) -> Rates:
    """Agreement, TPR, TNR and Cohen's kappa over the parsed verdicts."""
    # TODO: agreement is (tp + tn) / parsed; kappa removes the agreement chance alone would give.
    return Rates(agreement=0.0, tpr=0.0, tnr=0.0, kappa=0.0)


def corrected_pass_rate(observed: float, tpr: float, tnr: float) -> float:
    """The true pass rate implied by an observed judge pass rate (Rogan-Gladen), clamped to [0, 1]."""
    # TODO: (observed + tnr - 1) / (tpr + tnr - 1), and refuse a judge no better than chance.
    return observed
