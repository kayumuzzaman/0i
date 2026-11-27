# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Tests for Lab 21: Ambient Overnight Triage Agent."""

from __future__ import annotations

import copy
import json

import pytest

from bookrun.target import load

agent_mod = load("agent")

SAMPLE_ISSUES = [
    agent_mod.IssueItem(
        id="ISSUE-101",
        title="Postgres connection pool exhausted",
        description="Services seeing connection timeouts during peak load",
        severity="critical",
    ),
    agent_mod.IssueItem(
        id="ISSUE-102",
        title="Typo in footer link",
        description="Terms link has broken anchor",
        severity="low",
    ),
    agent_mod.IssueItem(
        id="ISSUE-103",
        title="High memory utilization in auth service",
        description="Memory climbed to 92% over 4 hours",
        severity="high",
    ),
]


def test_checkpoint_1_triages_issues_into_approval_inbox():
    agent = agent_mod.AmbientTriageAgent()
    processed = agent.run_triage_batch(SAMPLE_ISSUES)

    assert processed == 3
    assert len(agent.checkpoint.inbox) == 3
    assert agent.checkpoint.completed_issue_ids == [
        "ISSUE-101",
        "ISSUE-102",
        "ISSUE-103",
    ]

    # The expected decision is read from the typed recording, not authored as
    # a severity rule. A changed recording changes this expectation and fails.
    expected = {
        issue.id: agent_mod.text_from_responses_items(
            agent_mod.default_triage_recordings[issue.id]
        )
        for issue in SAMPLE_ISSUES
    }
    assert len(set(expected.values())) == 3  # not one canned answer
    for draft in agent.checkpoint.inbox:
        assert draft.proposed_action == expected[draft.issue_id]
        assert draft.idempotency_key == f"triage_draft_{draft.issue_id}"
        assert draft.status == "pending_approval"
        assert draft.timestamp == "2026-11-22T00:00:00Z"


def test_fails_closed_on_an_unrecorded_issue() -> None:
    agent = agent_mod.AmbientTriageAgent()
    with pytest.raises(RuntimeError, match="No recorded triage response for issue ISSUE-UNRECORDED"):
        agent.triage_issue(
            agent_mod.IssueItem(
                id="ISSUE-UNRECORDED",
                title="Unknown",
                description="Not in the recording",
                severity="critical",
            )
        )


def test_checkpoint_2_resumes_without_duplicate_drafts():
    # 1. First agent processes only first issue, then simulates worker termination
    agent1 = agent_mod.AmbientTriageAgent()
    agent1.triage_issue(SAMPLE_ISSUES[0])
    assert len(agent1.checkpoint.inbox) == 1

    saved_checkpoint = copy.deepcopy(agent1.checkpoint)

    # 2. Second agent resumes from saved_checkpoint and runs whole batch
    agent2 = agent_mod.AmbientTriageAgent(saved_checkpoint)
    newly_processed = agent2.run_triage_batch(SAMPLE_ISSUES)

    assert newly_processed == 2
    assert len(agent2.checkpoint.inbox) == 3

    # Exactly one draft per issue
    issue_ids = [d.issue_id for d in agent2.checkpoint.inbox]
    assert len(set(issue_ids)) == 3


def test_checkpoint_3_idempotency_keys_prevent_duplicates():
    agent = agent_mod.AmbientTriageAgent()
    agent.triage_issue(SAMPLE_ISSUES[0])
    assert len(agent.checkpoint.inbox) == 1

    second_call = agent.triage_issue(SAMPLE_ISSUES[0])
    assert second_call is not None
    assert second_call.idempotency_key == "triage_draft_ISSUE-101"
    assert len(agent.checkpoint.inbox) == 1


def test_kill_mid_run_resume_publishes_exactly_one_draft_per_key() -> None:
    downstream = agent_mod.create_downstream_ledger()
    agent = agent_mod.AmbientTriageAgent(
        downstream=downstream,
        checkpointer=agent_mod.MemorySaver(),
        thread_id="kill-resume-thread",
    )
    evidence = agent.run_with_kill_and_resume(SAMPLE_ISSUES)

    assert evidence.resumes >= 1
    assert evidence.replays >= 1  # the side effect was genuinely replayed
    assert sorted(evidence.downstream_keys) == [
        "triage_draft_ISSUE-101",
        "triage_draft_ISSUE-102",
        "triage_draft_ISSUE-103",
    ]
    assert evidence.downstream_size == 3
    assert len(evidence.inbox) == 3
    assert len({draft.issue_id for draft in evidence.inbox}) == 3


def test_second_pass_adds_no_drafts() -> None:
    downstream = agent_mod.create_downstream_ledger()
    agent = agent_mod.AmbientTriageAgent(
        downstream=downstream, thread_id="idempotent-pass-thread"
    )
    assert agent.run_triage_batch(SAMPLE_ISSUES) == 3
    assert agent.run_triage_batch(SAMPLE_ISSUES) == 0
    assert len(agent.checkpoint.inbox) == 3
    assert downstream.size() == 3


def test_recorded_provider_drives_the_proposed_action() -> None:
    class Provider:
        responses = None

        def __init__(self) -> None:
            self.responses = self

        def create(self, params: dict[str, object]) -> dict[str, object]:
            raw = params["input"][0]["content"]
            issue = json.loads(raw)
            return {
                "output": [
                    {
                        "type": "message",
                        "role": "assistant",
                        "content": f"RECORDED ACTION for {issue['id']}",
                    }
                ]
            }

    agent = agent_mod.AmbientTriageAgent(
        provider=Provider(), thread_id="recorded-provider-thread"
    )
    agent.run_triage_batch([SAMPLE_ISSUES[0]])
    assert agent.checkpoint.inbox[0].proposed_action == "RECORDED ACTION for ISSUE-101"
