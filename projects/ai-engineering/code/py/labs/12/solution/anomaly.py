"""Lab 12, checkpoint 4: finding the planted anomaly in the incident data.

Again, no private copy (R24): ``embed``, ``centroid`` and ``anomaly_score``
come from ``code/py/shared/retrieval``.
"""

from __future__ import annotations

from typing import TypedDict

from incidents import incident_text, load_incidents

from shared.retrieval import anomaly_score, centroid, embed


class AnomalyReport(TypedDict):
    id: str
    distance: float
    isAnomaly: bool
    plantedAnomaly: bool


def detect_anomalies(threshold: float = 0.25) -> list[AnomalyReport]:
    """Every incident, scored against the centroid of all 24 incidents' vectors.

    The embedding is {@link incident_text}'s structured description, not the
    free-text summary -- see ``incidents.py``'s module docstring. A reader can
    lower ``threshold`` to see ordinary incidents start to get flagged too,
    and raise it to see the three planted ones stop being flagged.
    """
    incidents = load_incidents()
    vectors = [embed(incident_text(incident)) for incident in incidents]
    middle = centroid(vectors)
    reports: list[AnomalyReport] = []
    for incident, vector in zip(incidents, vectors):
        scored = anomaly_score(vector, middle, threshold)
        reports.append(
            {
                "id": incident["id"],
                "distance": scored["distance"],
                "isAnomaly": scored["isAnomaly"],
                "plantedAnomaly": incident["plantedAnomaly"],
            }
        )
    return reports
