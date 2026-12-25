"""Lore Chapter 38 Example: Multi-Tenant RAG Pipeline.

Demonstrates tenant and group filtering, a placeholder embedding, and a fixed answer with citations.
"""

from dataclasses import dataclass


@dataclass
class DocumentRecord:
    id: str
    team_id: str
    access_groups: list[str]
    title: str
    content: str
    score: float


class LoreRagPipeline:
    def generate_embedding(self, text: str) -> dict[str, float | int]:
        # Stands in for an in-process ONNX MiniLM-L6-v2 model. Nothing is computed.
        return {"dim": 384, "norm": 1.0}

    def filter_and_retrieve(
        self, team_id: str, user_groups: list[str], query: str
    ) -> list[DocumentRecord]:
        documents: list[DocumentRecord] = [
            DocumentRecord(
                id="doc_kafka_01",
                team_id="platform",
                access_groups=["eng", "infra"],
                title="Kafka partition rebalance protocol and coordinator brokers",
                content="Kafka consumer groups rebalance automatically when partitions are reassigned.",
                score=0.942,
            ),
            DocumentRecord(
                id="doc_runbook_04",
                team_id="platform",
                access_groups=["infra"],
                title="Incident runbook for stuck partition consumer groups",
                content="Runbook procedures for unsticking rebalancing consumers.",
                score=0.825,
            ),
            DocumentRecord(
                id="doc_exec_confidential",
                team_id="platform",
                access_groups=["exec"],
                title="Executive roadmap for platform infrastructure",
                content="Confidential future plans.",
                score=0.99,
            ),
            DocumentRecord(
                id="doc_other_team",
                team_id="marketing",
                access_groups=["eng"],
                title="Marketing campaign analytics",
                content="Analytics dashboard.",
                score=0.89,
            ),
        ]

        return [
            doc
            for doc in documents
            if doc.team_id == team_id
            and any(g in user_groups for g in doc.access_groups)
        ]

    def synthesize_answer(self, query: str, docs: list[DocumentRecord]) -> str:
        citations = [f"[{d.id}]" for d in docs]
        return (
            f"Kafka partition rebalance is coordinated by the group coordinator broker {citations[0]}. "
            f"During consumer group rebalancing, partitions are reassigned according to the configured assignor strategy {citations[0]}. "
            f"In case of heartbeats timeout, failover procedures trigger as documented in runbook {citations[1]}."
        )


def run_demo() -> None:
    pipeline = LoreRagPipeline()
    user = {"id": "alice", "teamId": "platform", "groups": ["eng", "infra"]}
    query = "How do Kafka brokers handle partition rebalance?"

    print("=== Lore Multi-Tenant RAG Pipeline ===")
    print(
        f"User: {user['id']} (Team: {user['teamId']}, Groups: [{', '.join(user['groups'])}])"
    )
    print(f"Query: '{query}'\n")

    print("[1] Embedding Query (simulated: no model runs, the vector is a placeholder)...")
    emb = pipeline.generate_embedding(query)
    norm_val = float(emb["norm"])
    print(f"    Embedding vector dim: {emb['dim']}, norm: {norm_val:.4f}\n")

    print("[2] Access-Filtered Retrieval:")
    docs = pipeline.filter_and_retrieve(str(user["teamId"]), list(user["groups"]), query)
    print(f"    Matched {len(docs)} documents:")
    for doc in docs:
        print(
            f"    - {doc.id} (score: {doc.score:.3f}, groups: [{', '.join(doc.access_groups)}]): {doc.title}"
        )
    print()

    print("[3] Synthesizing Cited Response:")
    answer = pipeline.synthesize_answer(query, docs)
    print(f"    Answer: {answer}\n")

    print(f"Status: Turn completed with {len(docs)} valid citations.")


if __name__ == "__main__":
    run_demo()
