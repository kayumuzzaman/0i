from collections.abc import Iterable, Mapping
from types import MappingProxyType

WEIGHTS: Mapping[str, int] = MappingProxyType(
    {
        "agents-md": 20,
        "claude-md-imports-agents": 5,
        "test-command": 15,
        "lint-command": 10,
        "typecheck-command": 10,
        "reproducible-env": 10,
        "agent-skill": 10,
        "agent-hook": 10,
        "ci-static-analysis": 30,
    }
)


def weighted_score(passed: Iterable[str]) -> int:
    """The readiness weights from the Chapter 3 lab, and the score they produce.

    This code works. YOUR CHANGE: your team has decided that an agent's pull
    request reaching main without a static-analysis gate is its biggest risk.
    Raise the "ci-static-analysis" weight from 10 to 30 and leave every other
    weight alone. The weights then total 120, and the score is still a 0-100
    share: a repository that passes only the CI gate scores round(100 * 30 / 120)
    = 25.

    Contract (the tests check exactly this): return 100 * passed weight / total
    weight rounded half up, count a repeated id once, and raise ValueError whose
    message contains "unknown check" for an id that is not in WEIGHTS.
    """
    ids = set(passed)
    for check in ids:
        if check not in WEIGHTS:
            raise ValueError(f"unknown check: {check}")
    total = sum(WEIGHTS.values())
    earned = sum(w for check, w in WEIGHTS.items() if check in ids)
    return (200 * earned + total) // (2 * total)
