# pyright: reportTypedDictNotRequiredAccess=false

"""Exercise 17.3 Starter: hierarchical map-reduce on a recorded seam.

TODO: implement ``map_summarize_chunk``, ``reduce_summaries``,
``hierarchical_map_reduce`` and ``evaluate_summary_coverage``. Map summaries and
the report narrative must come from ``RecordedMapReduceProvider``; totals and
coverage are real arithmetic on those recorded items.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.agents import AgentMessage, MockAgentProvider


class IncidentRecord(TypedDict):
    id: str
    title: str
    severity: str
    service: str
    summary: str
    mitigation: str
    durationMinutes: int


class ChunkSummary(TypedDict):
    chunkIndex: int
    incidentCount: int
    servicesAffected: list[str]
    totalDowntimeMinutes: int
    criticalIncidentIds: list[str]
    keyHeadlines: list[str]
    summaryText: str


class ExecutiveSummary(TypedDict):
    totalIncidents: int
    totalDowntimeMinutes: int
    criticalIncidentsCount: int
    affectedServices: list[str]
    executiveReport: str
    coverageScore: float


class HierarchicalResult(TypedDict):
    chunkSummaries: list[ChunkSummary]
    executiveSummary: ExecutiveSummary


class RecordedChunk(TypedDict):
    servicesAffected: list[str]
    totalDowntimeMinutes: int
    criticalIncidentIds: list[str]
    keyHeadlines: list[str]
    summaryText: str


class RecordedNarrative(TypedDict):
    headline: str
    findingsHeading: str


# The sample data and recorded replies, given: the tests read them from this file, so leave them as they are.
SAMPLE_INCIDENTS: list[IncidentRecord] = [
    {
        "id": "KES-INC-001",
        "title": "Webhook delivery failure outage",
        "severity": "SEV1",
        "service": "relay-service",
        "summary": "Outgoing webhook deliveries timed out across all customer endpoints.",
        "mitigation": "Scaled Relay workers and flushed dead-letter queue.",
        "durationMinutes": 45,
    },
    {
        "id": "KES-INC-002",
        "title": "Document index ingestion latency",
        "severity": "SEV3",
        "service": "finch-service",
        "summary": "Finch document index updates delayed by 15 minutes.",
        "mitigation": "Restarted vector ingestion batch pipeline.",
        "durationMinutes": 30,
    },
    {
        "id": "KES-INC-003",
        "title": "Postgres replica deadlock under heavy read spike",
        "severity": "SEV2",
        "service": "billing-db",
        "summary": "Read queries stalled on billing accounts replica.",
        "mitigation": "Killed long-running lock query and added read replica.",
        "durationMinutes": 60,
    },
    {
        "id": "KES-INC-004",
        "title": "SSO certificate expiration warning",
        "severity": "SEV3",
        "service": "auth-service",
        "summary": "Identity cert nearing expiry within 48 hours.",
        "mitigation": "Rotated SAML certificate with zero customer downtime.",
        "durationMinutes": 20,
    },
    {
        "id": "KES-INC-005",
        "title": "Ingress gateway HTTP 504 gateway timeout",
        "severity": "SEV1",
        "service": "api-gateway",
        "summary": "Public API returning 504 errors for 12% of traffic.",
        "mitigation": "Enabled circuit breaker and scaled gateway pods.",
        "durationMinutes": 25,
    },
]
RECORDED_CHUNKS: dict[str, RecordedChunk] = {
    "KES-INC-001|KES-INC-002|KES-INC-003": {
        "servicesAffected": ["billing-db", "finch-service", "relay-service"],
        "totalDowntimeMinutes": 135,
        "criticalIncidentIds": ["KES-INC-001", "KES-INC-003"],
        "keyHeadlines": [
            "[KES-INC-001] SEV1 (relay-service): Webhook delivery failure outage - Scaled Relay workers and flushed dead-letter queue.",
            "[KES-INC-002] SEV3 (finch-service): Document index ingestion latency - Restarted vector ingestion batch pipeline.",
            "[KES-INC-003] SEV2 (billing-db): Postgres replica deadlock under heavy read spike - Killed long-running lock query and added read replica.",
        ],
        "summaryText": (
            "Chunk 1: 3 incidents affecting billing-db, finch-service, relay-service. "
            "Total duration: 135m. Critical incidents: KES-INC-001, KES-INC-003."
        ),
    },
    "KES-INC-004|KES-INC-005": {
        "servicesAffected": ["api-gateway", "auth-service"],
        "totalDowntimeMinutes": 45,
        "criticalIncidentIds": ["KES-INC-005"],
        "keyHeadlines": [
            "[KES-INC-004] SEV3 (auth-service): SSO certificate expiration warning - Rotated SAML certificate with zero customer downtime.",
            "[KES-INC-005] SEV1 (api-gateway): Ingress gateway HTTP 504 gateway timeout - Enabled circuit breaker and scaled gateway pods.",
        ],
        "summaryText": (
            "Chunk 2: 2 incidents affecting api-gateway, auth-service. Total duration: "
            "45m. Critical incidents: KES-INC-005."
        ),
    },
    "KES-INC-001|KES-INC-002": {
        "servicesAffected": ["finch-service", "relay-service"],
        "totalDowntimeMinutes": 75,
        "criticalIncidentIds": ["KES-INC-001"],
        "keyHeadlines": [
            "[KES-INC-001] SEV1 (relay-service): Webhook delivery failure outage - Scaled Relay workers and flushed dead-letter queue.",
            "[KES-INC-002] SEV3 (finch-service): Document index ingestion latency - Restarted vector ingestion batch pipeline.",
        ],
        "summaryText": (
            "Chunk 1: 2 incidents affecting finch-service, relay-service. Total duration: "
            "75m. Critical incidents: KES-INC-001."
        ),
    },
    "KES-INC-003|KES-INC-004": {
        "servicesAffected": ["auth-service", "billing-db"],
        "totalDowntimeMinutes": 80,
        "criticalIncidentIds": ["KES-INC-003"],
        "keyHeadlines": [
            "[KES-INC-003] SEV2 (billing-db): Postgres replica deadlock under heavy read spike - Killed long-running lock query and added read replica.",
            "[KES-INC-004] SEV3 (auth-service): SSO certificate expiration warning - Rotated SAML certificate with zero customer downtime.",
        ],
        "summaryText": (
            "Chunk 2: 2 incidents affecting auth-service, billing-db. Total duration: "
            "80m. Critical incidents: KES-INC-003."
        ),
    },
    "KES-INC-005": {
        "servicesAffected": ["api-gateway"],
        "totalDowntimeMinutes": 25,
        "criticalIncidentIds": ["KES-INC-005"],
        "keyHeadlines": [
            "[KES-INC-005] SEV1 (api-gateway): Ingress gateway HTTP 504 gateway timeout - Enabled circuit breaker and scaled gateway pods.",
        ],
        "summaryText": (
            "Chunk 3: 1 incident affecting api-gateway. Total duration: 25m. "
            "Critical incidents: KES-INC-005."
        ),
    },
}
RECORDED_NARRATIVE: RecordedNarrative = {
    "headline": "# Executive Incident Review",
    "findingsHeading": "## Key Findings & Remediations",
}


class RecordedMapReduceProvider:
    def __init__(
        self,
        chunks: dict[str, RecordedChunk] | None = None,
        narrative: RecordedNarrative | None = None,
    ) -> None:
        self.calls: list[str] = []
        self._chunks = RECORDED_CHUNKS if chunks is None else chunks
        self._narrative = RECORDED_NARRATIVE if narrative is None else narrative

    @staticmethod
    def _replay(key: str, fixture: object) -> str:
        message: AgentMessage = MockAgentProvider(
            [{"role": "assistant", "content": json.dumps(fixture)}]
        ).generate_next([{"role": "user", "content": key}])
        return str(message["content"])

    def map(self, ids: list[str]) -> RecordedChunk:
        key = "|".join(ids)
        self.calls.append(f"map:{key}")
        fixture = self._chunks.get(key)
        if fixture is None:
            raise ValueError(f"No recorded chunk summary for: {key}")
        return json.loads(self._replay(key, fixture))

    def reduce(self) -> RecordedNarrative:
        self.calls.append("reduce")
        return json.loads(self._replay("reduce", self._narrative))


def create_recorded_map_reduce_provider(
    chunks: dict[str, RecordedChunk] | None = None,
    narrative: RecordedNarrative | None = None,
) -> RecordedMapReduceProvider:
    return RecordedMapReduceProvider(chunks, narrative)


def map_summarize_chunk(
    incidents: list[IncidentRecord],
    chunk_index: int,
    provider: RecordedMapReduceProvider | None = None,
) -> ChunkSummary:
    raise NotImplementedError("TODO: implement map_summarize_chunk in Exercise 17.3")


def reduce_summaries(
    chunk_summaries: list[ChunkSummary],
    original_incidents: list[IncidentRecord],
    provider: RecordedMapReduceProvider | None = None,
) -> ExecutiveSummary:
    raise NotImplementedError("TODO: implement reduce_summaries in Exercise 17.3")


def hierarchical_map_reduce(
    incidents: list[IncidentRecord],
    chunk_size: int = 3,
    provider: RecordedMapReduceProvider | None = None,
) -> HierarchicalResult:
    raise NotImplementedError("TODO: implement hierarchical_map_reduce in Exercise 17.3")


def evaluate_summary_coverage(
    summary: ExecutiveSummary, original_incidents: list[IncidentRecord]
) -> dict[str, object]:
    raise NotImplementedError("TODO: implement evaluate_summary_coverage in Exercise 17.3")
