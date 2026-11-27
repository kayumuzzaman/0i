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


SAMPLE_INCIDENTS: list[IncidentRecord] = []
RECORDED_CHUNKS: dict[str, RecordedChunk] = {}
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
