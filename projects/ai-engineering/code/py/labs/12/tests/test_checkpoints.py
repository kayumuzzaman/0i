"""Lab 12's checkpoint tests.

The TypeScript twin of this suite lives at
``code/ts/labs/12/tests/checkpoints.test.ts``; the two assert the same
numbers, so a reader who moves between the language tracks sees one answer,
not two.
"""

from __future__ import annotations

import itertools
import json
from pathlib import Path

import pytest

from bookrun.target import load
from shared.retrieval import cosineSimilarity, embed

search_module = load("search")
anomaly_module = load("anomaly")
incidents_module = load("incidents")


def test_lab_works_with_recordings_only() -> None:
    """Checkpoint 1: everything in this lab runs offline, from shipped data.

    No model is downloaded and no network call is made: ``embed`` is a lookup
    over the corpus the shared retrieval layer ships, and the incidents come
    from the committed CSV.
    """
    incidents = incidents_module.load_incidents()
    assert len(incidents) == 24
    assert sum(incident["plantedAnomaly"] for incident in incidents) == 3
    results = search_module.search("Which platform service delivers webhooks?")
    assert len(results) == 5


def test_search_finds_the_relevant_document() -> None:
    """Checkpoint 2: the real Kestrel question ranks its own answer first.

    This is the same hand-checkable query the shared layer's own parity
    fixture records (``code/py/shared/parity.json``, entry ``retrieval.query``):
    KES-QUESTION-001 is answered by KES-DOC-001, and the shared layer's exact
    search ranks it first with a score of about 0.527.
    """
    results = search_module.search("Which platform service delivers webhooks?", k=5)
    assert len(results) == 5
    assert results[0]["id"] == "KES-DOC-001"
    assert results[0]["score"] > results[1]["score"]
    for earlier, later in itertools.pairwise(results):
        assert earlier["score"] >= later["score"]

    # A query with no match in the corpus still works: embed hashes it with the
    # same function that made every stored vector, so the search never raises
    # on novel text.
    assert len(search_module.search("completely unrelated nonsense text")) == 5

    with pytest.raises(TypeError, match="non-empty string"):
        search_module.search("")


def test_the_two_runtimes_agree_on_the_vector() -> None:
    """Checkpoint 3: the TypeScript and Python tracks embed the same text to
    the same vector, because both read the same shipped corpus file
    (``code/shared/retrieval/corpus.json``) with the same lookup rule.

    This is exactly the embedding half of
    ``code/{ts,py}/shared/parity.json``, re-checked here from the lab's own
    call site rather than only from the shared layer's own test suite.
    """
    fixture_path = (
        Path(__file__).resolve().parents[4] / "ts" / "shared" / "parity.json"
    )
    fixture = json.loads(fixture_path.read_text(encoding="utf-8"))["embedding"]
    vector = embed(fixture["text"])
    assert vector == fixture["vector"]
    assert len(vector) == fixture["dimensions"]
    assert cosineSimilarity(vector, vector) == pytest.approx(1)


def test_anomaly_flags_the_planted_incident() -> None:
    """Checkpoint 4: the three incidents with ``planted_anomaly: True`` are
    the ones the detector flags, and the 21 ordinary incidents are not."""
    reports = anomaly_module.detect_anomalies(0.25)
    assert len(reports) == 24
    flagged = {report["id"] for report in reports if report["isAnomaly"]}
    planted = {report["id"] for report in reports if report["plantedAnomaly"]}
    assert flagged == planted
    assert flagged == {"KES-INCIDENT-007", "KES-INCIDENT-018", "KES-INCIDENT-023"}
    # The gap between the two groups is wide: every ordinary incident is well
    # under the threshold and every planted one is well over it.
    for report in reports:
        if report["plantedAnomaly"]:
            assert report["distance"] > 0.3
        else:
            assert report["distance"] < 0.1
