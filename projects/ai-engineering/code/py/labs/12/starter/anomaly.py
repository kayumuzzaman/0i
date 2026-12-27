"""Lab 12, checkpoint 4: finding the planted anomaly in the incident data.

TODO: embed every incident's ``incident_text``, find their centroid, and score
each one against it with the shared retrieval layer's ``anomaly_score``.
"""

from __future__ import annotations

from typing import TypedDict


class AnomalyReport(TypedDict):
    id: str
    distance: float
    isAnomaly: bool
    plantedAnomaly: bool


def detect_anomalies(threshold: float = 0.25) -> list[AnomalyReport]:
    """Every incident, scored against the centroid of all 24 incidents' vectors."""
    # TODO: replace this with a real anomaly detector.
    return []
