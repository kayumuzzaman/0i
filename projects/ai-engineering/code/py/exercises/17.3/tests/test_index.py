"""Exercise 17.3: map/reduce decisions come from recorded items."""

from __future__ import annotations

import pytest

from bookrun.target import load

target = load("index")
incidents = target.SAMPLE_INCIDENTS


def test_maps_chunk_from_recorded_summary() -> None:
    provider = target.create_recorded_map_reduce_provider()
    chunk = incidents[:3]
    key = "|".join(item["id"] for item in chunk)
    summary = target.map_summarize_chunk(chunk, 1, provider)
    recorded = target.RECORDED_CHUNKS[key]
    assert f"map:{key}" in provider.calls
    assert summary["chunkIndex"] == 1
    assert summary["incidentCount"] == 3
    assert summary["totalDowntimeMinutes"] == recorded["totalDowntimeMinutes"]
    assert summary["servicesAffected"] == recorded["servicesAffected"]
    assert summary["criticalIncidentIds"] == recorded["criticalIncidentIds"]
    assert len(summary["keyHeadlines"]) == 3


def test_reduces_recorded_chunks_into_executive_report() -> None:
    provider = target.create_recorded_map_reduce_provider()
    chunk1 = target.map_summarize_chunk(incidents[:3], 1, provider)
    chunk2 = target.map_summarize_chunk(incidents[3:5], 2, provider)
    summary = target.reduce_summaries([chunk1, chunk2], incidents, provider)
    assert "reduce" in provider.calls
    assert summary["totalIncidents"] == 5
    assert summary["totalDowntimeMinutes"] == 180
    assert summary["criticalIncidentsCount"] == 3
    assert "api-gateway" in summary["affectedServices"]
    assert "relay-service" in summary["affectedServices"]
    assert summary["coverageScore"] == 1.0
    assert target.RECORDED_NARRATIVE["headline"] in summary["executiveReport"]
    assert target.RECORDED_NARRATIVE["findingsHeading"] in summary["executiveReport"]


def test_measures_coverage_of_reported_critical_incidents() -> None:
    result = target.hierarchical_map_reduce(incidents, 2)
    assert len(result["chunkSummaries"]) == 3
    assert result["executiveSummary"]["totalIncidents"] == 5
    assert result["executiveSummary"]["coverageScore"] >= 0.99
    judged = target.evaluate_summary_coverage(result["executiveSummary"], incidents)
    assert judged["coverageScore"] == 1.0
    assert judged["missingCriticalIds"] == []


def test_rejects_non_positive_chunk_sizes() -> None:
    with pytest.raises(ValueError, match="chunkSize must be greater than 0"):
        target.hierarchical_map_reduce(incidents, 0)


def test_mutation_dropping_recorded_critical_id_lowers_coverage() -> None:
    original = target.RECORDED_CHUNKS["KES-INC-005"]
    mutated: dict[str, object] = {**original, "criticalIncidentIds": []}
    provider = target.create_recorded_map_reduce_provider(
        {**target.RECORDED_CHUNKS, "KES-INC-005": mutated}
    )
    result = target.hierarchical_map_reduce(incidents, 2, provider)
    assert result["executiveSummary"]["coverageScore"] < 1
    assert result["executiveSummary"]["criticalIncidentsCount"] == 2


def test_fails_closed_for_unrecorded_chunk() -> None:
    unknown = [{**incidents[0], "id": "KES-INC-999"}]
    with pytest.raises(ValueError, match="No recorded chunk summary"):
        target.map_summarize_chunk(unknown, 1)
