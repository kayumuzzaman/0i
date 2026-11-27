"""Tests for Lab 38: Multi-Tenant Access-Filtered RAG Gateway with Streaming Citations."""

import json

from bookrun.target import load

lab = load("lore_rag_gateway")


def test_checkpoint_1_enforces_team_tenant_and_access_groups() -> None:
    gateway = lab.LoreRagGateway()
    gateway.add_document(
        lab.KnowledgeDocument(
            id="doc-1",
            team_id="security",
            access_groups=["soc", "auditors"],
            title="SOC 2 Type II Report",
            text="Audit findings and controls verification.",
            embedding=[1.0, 0.0, 0.0],
        )
    )
    gateway.add_document(
        lab.KnowledgeDocument(
            id="doc-2",
            team_id="security",
            access_groups=["exec"],
            title="Executive Compensation Audit",
            text="Confidential executive review.",
            embedding=[0.0, 1.0, 0.0],
        )
    )
    gateway.add_document(
        lab.KnowledgeDocument(
            id="doc-3",
            team_id="platform",
            access_groups=["soc"],
            title="Platform Key Rotation Policy",
            text="Key management procedures.",
            embedding=[0.0, 0.0, 1.0],
        )
    )

    user = lab.UserContext(
        user_id="u-101",
        team_id="security",
        roles=["analyst"],
        access_groups=["soc"],
    )

    accessible = gateway.filter_documents_for_user(user)
    assert len(accessible) == 1
    assert accessible[0].id == "doc-1"


def test_checkpoint_2_ranks_accessible_documents_by_cosine_similarity() -> None:
    gateway = lab.LoreRagGateway()
    gateway.add_document(
        lab.KnowledgeDocument(
            id="doc-high",
            team_id="eng",
            access_groups=["dev"],
            title="Microservice RPC latency specs",
            text="Target P99 latency is 15ms.",
            embedding=[0.9, 0.1, 0.0],
        )
    )
    gateway.add_document(
        lab.KnowledgeDocument(
            id="doc-low",
            team_id="eng",
            access_groups=["dev"],
            title="Office lunch policy",
            text="Catering arrives at 12:30 PM.",
            embedding=[0.1, 0.9, 0.0],
        )
    )

    user = lab.UserContext(
        user_id="u-202",
        team_id="eng",
        roles=["developer"],
        access_groups=["dev"],
    )

    ranked = gateway.rank_documents(user, [1.0, 0.0, 0.0], top_k=2)
    assert len(ranked) == 2
    assert ranked[0].doc.id == "doc-high"
    assert ranked[0].score > 0.9
    assert ranked[1].doc.id == "doc-low"


def test_checkpoint_3_generates_sequential_sse_stream_events() -> None:
    gateway = lab.LoreRagGateway()
    ranked_docs = [
        lab.RankedDocument(
            doc=lab.KnowledgeDocument(
                id="doc-k8s",
                team_id="infra",
                access_groups=["sre"],
                title="Kubernetes Cluster Auto-scaler Guide",
                text="Horizontal Pod Autoscalers scale pods based on metrics.",
                embedding=[1.0, 0.0, 0.0],
            ),
            score=0.95,
        )
    ]

    events = gateway.generate_stream_events(
        "How does autoscaling work?", ranked_docs=ranked_docs
    )
    assert len(events) >= 3

    event_types = [e.event for e in events]
    assert "delta" in event_types
    assert "citation" in event_types
    assert "finish" in event_types

    citation = next(e for e in events if e.event == "citation")
    data = json.loads(citation.data)
    assert data["docId"] == "doc-k8s"
    assert data["score"] == 0.95
