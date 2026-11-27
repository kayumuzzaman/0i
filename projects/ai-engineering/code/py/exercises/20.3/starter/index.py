"""Exercise 20.3 Starter: Multi-Agent Consensus Aggregator."""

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


def evaluate_consensus(_votes: list[AgentVote], _threshold: float = 0.5) -> ConsensusResult:
    # TODO: Calculate votes, ratio, and threshold approval
    return {
        "approved": False,
        "approvals": 0,
        "rejections": 0,
        "abstentions": 0,
        "ratio": 0.0,
    }
