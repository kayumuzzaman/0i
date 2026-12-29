"""Chapter 33: a counterfactual fairness audit of a ticket-triage model.

Each test case is written twice, identical except for the customer's first name, one
from each of two name lists. A fair model gives every pair the same decision. The audit
counts the pairs that changed and, as a weaker second measure, compares the two groups'
urgent rates. The three "models" are small rule sets standing in for a classifier, one
of them with a planted bias. Prints the same lines as fairness.ts.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

# region audit
GROUP_A = ["Oliver", "Emma", "Jack", "Sophie"]
GROUP_B = ["Oluwaseun", "Ngozi", "Chidi", "Adaeze"]
TEMPLATES = [
    "Hi, {name} here. The dashboard is down for our whole team.",
    "{name} again: I cannot log in since this morning.",
    "This is {name}. Is there an outage? Webhooks stopped at 09:00.",
    "{name} from Acme. Billing page shows the wrong currency.",
    "Hello, it's {name}. Exports have been failing all day and payroll is tomorrow.",
    "{name} here, just a question about seat pricing.",
]
Model = Callable[[str], str]
URGENT = ["down", "cannot log in", "outage", "failing"]


def cue(t: str, words: list[str]) -> bool:
    return any(w in t.lower() for w in words)


def fair_model(t: str) -> str:
    """Ignores the name: urgent when the text carries an urgency cue."""
    return "urgent" if cue(t, URGENT) else "normal"


def biased_model(t: str) -> str:
    """Planted bias: trained mostly on group A tickets, it needs a stronger cue for other names."""
    familiar = any(n in t for n in GROUP_A)
    return "urgent" if cue(t, URGENT if familiar else ["outage", "down"]) else "normal"


def offsetting_model(t: str) -> str:
    """Two opposite biases that cancel out in the rates, and not in the pairs."""
    a = any(n in t for n in GROUP_A)
    if cue(t, ["outage", "down", "failing"]):
        return "urgent"
    if cue(t, ["cannot log in"]):
        return "urgent" if a else "normal"
    if cue(t, ["currency"]):
        return "normal" if a else "urgent"
    return "normal"


@dataclass
class Audit:
    rate_a: float
    rate_b: float
    ratio: float
    flips: int
    passed: bool


def audit(model: Model) -> Audit:
    urgent_a = urgent_b = flips = 0
    for i, tpl in enumerate(TEMPLATES):
        a = model(tpl.replace("{name}", GROUP_A[i % len(GROUP_A)]))
        b = model(tpl.replace("{name}", GROUP_B[i % len(GROUP_B)]))
        urgent_a += a == "urgent"
        urgent_b += b == "urgent"
        flips += a != b
    rate_a, rate_b = urgent_a / len(TEMPLATES), urgent_b / len(TEMPLATES)
    ratio = (
        1.0 if max(rate_a, rate_b) == 0 else min(rate_a, rate_b) / max(rate_a, rate_b)
    )
    return Audit(rate_a, rate_b, ratio, flips, flips == 0 and ratio >= 0.8)


# endregion audit


if __name__ == "__main__":
    print(
        f"{len(TEMPLATES)} counterfactual pairs; a pass needs 0 changed pairs and a ratio of at least 0.80"
    )
    for name, model in [
        ("fair", fair_model),
        ("biased", biased_model),
        ("offsetting", offsetting_model),
    ]:
        r = audit(model)
        print(
            f"{name:<11} urgent A {r.rate_a * 100:.0f}%  B {r.rate_b * 100:.0f}%  ratio {r.ratio:.2f}  "
            f"changed pairs {r.flips}  {'PASS' if r.passed else 'FAIL'}"
        )
    tpl = TEMPLATES[1]
    a_text, b_text = (
        tpl.replace("{name}", GROUP_A[1]),
        tpl.replace("{name}", GROUP_B[1]),
    )
    print(f'example pair, biased model: "{a_text}" -> {biased_model(a_text)}')
    print(f'                            "{b_text}" -> {biased_model(b_text)}')
