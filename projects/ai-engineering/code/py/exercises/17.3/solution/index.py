# pyright: reportTypedDictNotRequiredAccess=false

"""Exercise 17.3: hierarchical map-reduce with recorded map/reduce decisions.

The map stage's chunk summaries and the reduce stage's report narrative are
recorded items returned through the shared agent provider, keyed by the
incident ids they cover. Aggregation and coverage are real arithmetic on those
recorded values; no keyword rule invents a summary.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.agents import AgentMessage, MockAgentProvider

Severity = str  # "SEV1" | "SEV2" | "SEV3" in the fixture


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
    """Typed seam over the shared provider."""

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
    provider = provider or create_recorded_map_reduce_provider()
    recorded = provider.map([incident["id"] for incident in incidents])
    return {
        "chunkIndex": chunk_index,
        "incidentCount": len(incidents),
        "servicesAffected": list(recorded["servicesAffected"]),
        "totalDowntimeMinutes": recorded["totalDowntimeMinutes"],
        "criticalIncidentIds": list(recorded["criticalIncidentIds"]),
        "keyHeadlines": list(recorded["keyHeadlines"]),
        "summaryText": recorded["summaryText"],
    }


def reduce_summaries(
    chunk_summaries: list[ChunkSummary],
    original_incidents: list[IncidentRecord],
    provider: RecordedMapReduceProvider | None = None,
) -> ExecutiveSummary:
    provider = provider or create_recorded_map_reduce_provider()
    total_incidents = sum(chunk["incidentCount"] for chunk in chunk_summaries)
    total_downtime = sum(chunk["totalDowntimeMinutes"] for chunk in chunk_summaries)
    services: set[str] = set()
    critical_ids: set[str] = set()
    for chunk in chunk_summaries:
        services.update(chunk["servicesAffected"])
        critical_ids.update(chunk["criticalIncidentIds"])
    original_critical = [
        incident
        for incident in original_incidents
        if incident["severity"] in ("SEV1", "SEV2")
    ]
    preserved = sum(1 for incident in original_critical if incident["id"] in critical_ids)
    coverage = (
        round(preserved / len(original_critical), 4) if original_critical else 1.0
    )
    narrative = provider.reduce()
    lines = [
        narrative["headline"],
        (
            f"Total Incidents: {total_incidents} | Total Impact Duration: "
            f"{total_downtime} minutes"
        ),
        f"Critical Outages (SEV1/SEV2): {len(critical_ids)}",
        f"Impacted Services: {', '.join(sorted(services))}",
        "",
        narrative["findingsHeading"],
        *[
            f"- {headline}"
            for chunk in chunk_summaries
            for headline in chunk["keyHeadlines"]
        ],
    ]
    return {
        "totalIncidents": total_incidents,
        "totalDowntimeMinutes": total_downtime,
        "criticalIncidentsCount": len(critical_ids),
        "affectedServices": sorted(services),
        "executiveReport": "\n".join(lines),
        "coverageScore": coverage,
    }


def hierarchical_map_reduce(
    incidents: list[IncidentRecord],
    chunk_size: int = 3,
    provider: RecordedMapReduceProvider | None = None,
) -> HierarchicalResult:
    provider = provider or create_recorded_map_reduce_provider()
    if chunk_size <= 0:
        raise ValueError("chunkSize must be greater than 0")
    chunks = [
        incidents[i : i + chunk_size] for i in range(0, len(incidents), chunk_size)
    ]
    summaries = [
        map_summarize_chunk(chunk, index + 1, provider)
        for index, chunk in enumerate(chunks)
    ]
    return {
        "chunkSummaries": summaries,
        "executiveSummary": reduce_summaries(summaries, incidents, provider),
    }


def evaluate_summary_coverage(
    summary: ExecutiveSummary, original_incidents: list[IncidentRecord]
) -> dict[str, object]:
    """Coverage is a real measurement against the source, not a model call."""
    critical = [
        incident
        for incident in original_incidents
        if incident["severity"] in ("SEV1", "SEV2")
    ]
    missing = [
        incident["id"]
        for incident in critical
        if incident["id"] not in summary["executiveReport"]
    ]
    preserved = len(critical) - len(missing)
    return {
        "coverageScore": round(preserved / len(critical), 4) if critical else 1.0,
        "missingCriticalIds": missing,
    }
