"""Lab 12's incident data: the 24 Kestrel incidents, as text an embedding can score.

The incidents live in ``code/shared/kestrel/full/incidents.csv``, a file this
lab does not own and does not regenerate (it is validated Kestrel data from
M4). Three of the 24 rows carry ``planted_anomaly: True`` -- an incident whose
duration and request count are far outside the other 21's range, put there on
purpose so a reader can check that an anomaly detector finds it.

``incident_text`` is this lab's own choice, not the shared layer's: the shared
retrieval layer only pins ``embed``, ``cosineSimilarity``, ``centroid`` and
``anomalyScore`` (R24). What text goes *into* ``embed`` is a modelling
decision Chapter 12 makes and explains: the incident's free-text summary is
mostly about *what* went wrong, which three cross-theme incidents do not share
a vocabulary for, so embedding the summary alone does not separate them from
the other 21. A short, structured description of *how unusual* the incident
was -- its severity, and whether its duration and blast radius were ``typical``
or ``extreme`` -- does.
"""

from __future__ import annotations

import csv
from pathlib import Path
from typing import TypedDict

INCIDENTS_FILE = Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full" / "incidents.csv"

#: Above this many minutes, the chapter calls a duration "extreme" rather than
#: "typical". Every one of the 21 ordinary incidents resolves in 98 minutes or
#: less; all three planted anomalies take 379 minutes or more.
DURATION_EXTREME_MINUTES = 150

#: Above this many affected requests, the chapter calls the blast radius
#: "extreme". The ordinary incidents top out at 1,704; the planted ones start
#: at 4,497.
REQUESTS_EXTREME_COUNT = 3000

#: A cosine distance above this is flagged. The structured text below puts the
#: 21 ordinary incidents at a distance of 0.059 to 0.087 from the centroid and
#: the three planted ones at 0.394 to 0.422, so the exact value only has to sit
#: somewhere in that wide gap.
ANOMALY_THRESHOLD = 0.25


class Incident(TypedDict):
    id: str
    summary: str
    severity: str
    durationMinutes: int
    affectedRequests: int
    theme: str
    plantedAnomaly: bool


def load_incidents() -> list[Incident]:
    """Every row of ``incidents.csv``, in file order.

    The file's first line is a ``# SYNTHETIC FICTION`` comment, not a header,
    so it is skipped before the real header row.
    """
    with INCIDENTS_FILE.open(encoding="utf-8", newline="") as handle:
        next(handle)  # the "# SYNTHETIC FICTION" comment line
        rows = list(csv.DictReader(handle))
    return [
        {
            "id": row["id"],
            "summary": row["summary"],
            "severity": row["severity"],
            "durationMinutes": int(row["duration_minutes"]),
            "affectedRequests": int(row["affected_requests"]),
            "theme": row["theme"],
            "plantedAnomaly": row["planted_anomaly"] == "True",
        }
        for row in rows
    ]


def incident_text(incident: Incident) -> str:
    """The text {@link embed} scores: severity, two unusualness buckets and theme.

    Not the free-text summary -- see the module docstring for why.
    """
    duration_bucket = "extreme" if incident["durationMinutes"] > DURATION_EXTREME_MINUTES else "typical"
    requests_bucket = "extreme" if incident["affectedRequests"] > REQUESTS_EXTREME_COUNT else "typical"
    return (
        f"severity {incident['severity']} duration {duration_bucket} "
        f"requests {requests_bucket} theme {incident['theme']}"
    )
