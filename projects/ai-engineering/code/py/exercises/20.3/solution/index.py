"""Exercise 20.3 Solution: Multi-Agent Consensus Aggregator."""

from __future__ import annotations

from typing import NotRequired, TypedDict


class AgentVote(TypedDict):
    agent: str
    decision: str
    reasoning: NotRequired[str]


class ConsensusResult(TypedDict):
    approved: bool
    approvals: int
    rejections: int
    abstentions: int
    ratio: float


def evaluate_consensus(votes: list[AgentVote], threshold: float = 0.5) -> ConsensusResult:
    approvals = sum(1 for v in votes if v["decision"] == "approve")
    rejections = sum(1 for v in votes if v["decision"] == "reject")
    abstentions = sum(1 for v in votes if v["decision"] == "abstain")

    active = approvals + rejections
    ratio = (approvals / active) if active > 0 else 0.0
    approved = active > 0 and ratio >= threshold

    return {
        "approved": approved,
        "approvals": approvals,
        "rejections": rejections,
        "abstentions": abstentions,
        "ratio": round(ratio, 2),
    }
