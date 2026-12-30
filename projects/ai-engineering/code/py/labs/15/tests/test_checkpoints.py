"""Lab 15's checkpoint tests.

The TypeScript twin of this suite lives at
``code/ts/labs/15/tests/checkpoints.test.ts``; the two assert the same
numbers, so a reader who moves between the language tracks sees one score,
not two.

The four checkpoints are the chapter's promises:

1. The lab works offline, with the recordings only.
2. Reranking improves nDCG.
3. The access filter never leaks.
4. Query rewriting is honest about what label-free templates can do.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, TypedDict

import pytest

from bookrun.target import load
from shared.retrieval import IndexEntry, buildCorpusIndex, embed, retrieve

module = load("index")
evaluate = module.evaluate
migrateIndex = module.migrateIndex
parseDocument = module.parseDocument
rerankCandidates = module.rerankCandidates
retrieveForUser = module.retrieveForUser
rewriteQuery = module.rewriteQuery
summarize = module.summarize
accessCases = module.accessCases
corpusDocuments = module.corpusDocuments
users = module.users
mayRead = module.mayRead
compareWithManagedFileSearch = module.compareWithManagedFileSearch
loadManagedFileSearchRecording = module.loadManagedFileSearchRecording

#: The Kestrel reader the lab's examples ask questions as.
READER = {
    "id": "kestrel-platform-reader",
    "tenantId": "kestrel-platform",
    "accessGroups": ["engineering", "support"],
}


# ---------------------------------------------------------------------------
# checkpoint 1: the lab works offline, with the recordings only
# ---------------------------------------------------------------------------


def test_parses_a_document_into_chunks_that_carry_its_summary() -> None:
    parsed = parseDocument(
        {
            "id": "KES-DOC-001",
            "title": "Platform service map",
            "text": (
                "Platform service map\nRelay delivers webhooks; Atlas accepts "
                "API traffic and Finch builds the document index."
            ),
            "tenantId": "kestrel-platform",
            "accessGroups": ["engineering", "support"],
        },
        {"chunkSize": 40, "overlap": 5},
    )
    assert parsed["summary"] == (
        "Platform service map: Relay delivers webhooks; Atlas accepts API "
        "traffic and Finch builds the document index."
    )
    assert len(parsed["chunks"]) > 1
    for piece in parsed["chunks"]:
        assert piece["text"].startswith(f"{parsed['summary']}\n")
        assert piece["id"].startswith("KES-DOC-001-")


def test_drops_the_summary_when_contextual_parsing_is_off() -> None:
    parsed = parseDocument(
        {
            "id": "KES-DOC-001",
            "title": "Platform service map",
            "text": "Platform service map\nRelay delivers webhooks.",
        },
        {"chunkSize": 40, "overlap": 5, "contextual": False},
    )
    for piece in parsed["chunks"]:
        assert not piece["text"].startswith("Platform service map:")


def test_rewrites_a_question_into_the_recorded_queries() -> None:
    rewritten = rewriteQuery("Which platform service delivers webhooks?")
    assert rewritten[0] == "Which platform service delivers webhooks?"
    assert len(rewritten) == 3
    # The multi-query paraphrase is a question again; the HyDE hypothetical
    # is a statement.
    assert "?" in rewritten[1]
    assert "?" not in rewritten[2]
    # The three are three different strings.
    assert len(set(rewritten)) == 3


def test_returns_a_question_it_has_no_rewrites_for_unchanged() -> None:
    assert rewriteQuery("A question the lab has never seen") == [
        "A question the lab has never seen"
    ]


def test_reranks_the_candidates_with_the_recorded_scores() -> None:
    index = buildCorpusIndex()
    query = "Which platform service delivers webhooks?"
    candidates = retrieve(embed(query), index, {"k": 10})
    reranked = rerankCandidates(query, candidates, {"topK": 10})
    assert len(reranked) == 10
    # The reranked list is a re-ordering of the same candidates.
    assert {c["id"] for c in reranked} == {c["id"] for c in candidates}
    # And it is not the same order: the reranker moved something.
    assert [c["id"] for c in reranked] != [c["id"] for c in candidates]
    # The scores come down the list.
    for i in range(1, len(reranked)):
        assert reranked[i]["rerankScore"] <= reranked[i - 1]["rerankScore"]


def test_keeps_the_first_k_results() -> None:
    index = buildCorpusIndex()
    query = "Which platform service delivers webhooks?"
    candidates = retrieve(embed(query), index, {"k": 10})
    assert len(rerankCandidates(query, candidates, {"topK": 3})) == 3


class MigrationIndex(TypedDict):
    name: str
    entries: list[dict[str, Any]]


def test_migrates_an_index_in_batches_and_reports_what_it_did() -> None:
    source: MigrationIndex = {
        "name": "kestrel-v1",
        "entries": [
            {
                "id": f"KES-DOC-{i + 1:03d}",
                "vector": [1, 0, 0],
                "tenantId": "kestrel-platform",
                "accessGroups": ["engineering"],
            }
            for i in range(23)
        ],
    }
    target: MigrationIndex = {"name": "kestrel-v2", "entries": []}
    clock = [1000]

    def fixed_clock() -> float:
        clock[0] += 5
        return clock[0]

    report = migrateIndex(source, target, {"batchSize": 10, "now": fixed_clock})
    assert report["total"] == 23
    assert report["moved"] == 23
    assert report["batches"] == 3
    assert report["cutover"] is True
    assert report["durationMs"] > 0
    assert len(target["entries"]) == 23
    # The source is untouched: the target is a copy.
    assert len(source["entries"]) == 23


def test_evaluates_the_pipeline_on_the_held_out_split() -> None:
    report = evaluate({"split": "test"})
    assert report["split"] == "test"
    assert report["questions"] == 12
    assert report["k"] == 5
    assert report["before"]["recallAtK"] > 0
    assert report["after"]["recallAtK"] > 0


# ---------------------------------------------------------------------------
# checkpoint 2: reranking improves nDCG
# ---------------------------------------------------------------------------


def test_improves_the_held_out_splits_ndcg_and_recall() -> None:
    report = evaluate({"split": "test"})
    assert report["after"]["ndcg"] > report["before"]["ndcg"]
    assert report["after"]["recallAtK"] >= report["before"]["recallAtK"]
    assert report["after"]["meanReciprocalRank"] > report["before"]["meanReciprocalRank"]


def test_improves_every_split_not_only_the_held_out_one() -> None:
    for split in ("train", "validation", "test"):
        report = evaluate({"split": split})
        assert report["after"]["ndcg"] > report["before"]["ndcg"]


def test_matches_the_trained_models_pinned_held_out_measurement() -> None:
    report = evaluate({"split": "test"})
    # An actual held-out run of the trained learning-to-rank model, not a
    # hand-written stand-in's EXAMPLE values.
    assert report["before"]["meanReciprocalRank"] == pytest.approx(0.423611, abs=1e-6)
    assert report["after"]["meanReciprocalRank"] == pytest.approx(0.583333, abs=1e-6)
    assert report["after"]["ndcg"] == pytest.approx(0.518858, abs=1e-6)


# ---------------------------------------------------------------------------
# checkpoint 3: the access filter never leaks
# ---------------------------------------------------------------------------


def test_agrees_with_the_kestrel_rule_on_all_400_shipped_cases() -> None:
    cases = accessCases()
    assert len(cases) == 400
    by_id = {user["id"]: user for user in users()}
    by_doc = {document["id"]: document for document in corpusDocuments()}
    mismatches = 0
    for entry in cases:
        user = by_id.get(entry["userId"])
        document = by_doc.get(entry["docId"])
        if user is None or document is None:
            mismatches += 1
            continue
        allowed = mayRead(user, document)
        if allowed != entry["expectedAllow"]:
            mismatches += 1
    assert mismatches == 0


def test_never_returns_a_document_the_user_may_not_read() -> None:
    by_id = {user["id"]: user for user in users()}
    by_doc = {document["id"]: document for document in corpusDocuments()}
    for entry in accessCases():
        user = by_id.get(entry["userId"])
        if user is None:
            continue
        returned = retrieveForUser(
            "Which platform service delivers webhooks?",
            user,
            {"candidateCount": 40, "topK": 20},
        )
        for candidate in returned:
            document = by_doc.get(candidate["id"])
            if document is None:
                continue
            assert mayRead(user, document) is True


def test_forbidden_documents_take_no_places_among_the_candidates() -> None:
    # A filter that runs after the search gives fewer results for five candidates than for
    # forty: forbidden documents took some of the five places.
    for user in users():
        few, many = (
            retrieveForUser(
                "Which platform service delivers webhooks?",
                user,
                {"candidateCount": count, "topK": 5},
            )
            for count in (5, 40)
        )
        assert [c["id"] for c in few] == [c["id"] for c in many], user["id"]


def test_does_not_even_score_a_forbidden_document() -> None:
    # The filter runs *inside* the retrieval, so a forbidden document never
    # gets a score. This checks the shape of the rule directly: a candidate
    # with no tenant, or no groups, is denied.
    user = {
        "id": "kestrel-platform-reader",
        "tenantId": "kestrel-platform",
        "accessGroups": ["engineering"],
    }
    index = buildCorpusIndex()

    def predicate(entry: IndexEntry) -> bool:
        if entry.get("tenantId") != user["tenantId"]:
            return False
        groups: list[str] = entry.get("accessGroups") or []
        if not groups:
            return False
        return any(group in user["accessGroups"] for group in groups)

    scored = retrieve(
        embed("Which platform service delivers webhooks?"),
        index,
        {"k": 40, "filter": predicate},
    )
    for candidate in scored:
        # A candidate that carries no permissions of its own is denied, so
        # every candidate that comes back has a tenant and at least one group.
        assert candidate.get("tenantId") == "kestrel-platform"
        assert len(candidate.get("accessGroups") or []) > 0


def test_returns_nothing_to_a_reader_with_no_groups() -> None:
    results = retrieveForUser(
        "Which platform service delivers webhooks?",
        {"id": "nobody", "tenantId": "kestrel-platform", "accessGroups": []},
    )
    assert results == []


def test_returns_nothing_across_the_tenant_boundary() -> None:
    results = retrieveForUser(
        "Which platform service delivers webhooks?",
        {
            "id": "outsider",
            "tenantId": "another-tenant",
            "accessGroups": ["engineering", "support"],
        },
    )
    assert results == []


# ---------------------------------------------------------------------------
# checkpoint 4: query rewriting recovers the missed question
# ---------------------------------------------------------------------------


def test_the_hyde_rewrite_recovers_the_missed_question_and_fusion_at_five_drops_it() -> None:
    # This question is one the plain vector search misses: its one relevant
    # document, KES-DOC-014, is seventh. An earlier table of rewrites
    # recovered it only by quoting the gold answer -- label leakage, including
    # on the held-out split. The question-only templates shipped here are
    # scored honestly (every text, rewrites included, is hashed with the same
    # function as the corpus), and the test records what they really do.
    question = "How quickly must Platform group revocation affect source fetches?"
    index = buildCorpusIndex()

    def top(query: str) -> list[str]:
        return [c["id"] for c in retrieve(embed(query), index, {"k": 5})]

    assert "KES-DOC-014" not in top(question)

    original, paraphrase, hyde = rewriteQuery(question)
    assert original == question
    # The multi-query paraphrase only adds framing words, and does not help.
    assert "KES-DOC-014" not in top(paraphrase)
    # The HyDE passage is declarative, like the document, and finds it fifth.
    assert top(hyde).index("KES-DOC-014") == 4

    # Fuse the three top-5 lists with reciprocal rank fusion (k = 60) and cut
    # at five, and the recovery is lost again: the documents that two or three
    # queries found outrank the one only HyDE found.
    fused: dict[str, float] = {}
    for query in (original, paraphrase, hyde):
        for rank, doc_id in enumerate(top(query)):
            fused[doc_id] = fused.get(doc_id, 0.0) + 1 / (60 + rank + 1)
    cut = [doc_id for doc_id, _ in sorted(fused.items(), key=lambda kv: (-kv[1], kv[0]))][:5]
    assert "KES-DOC-014" not in cut


def test_never_quotes_the_gold_answer_in_a_rewrite() -> None:
    answers: dict[str, str] = {}
    questions_file = Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full" / "questions.jsonl"
    for line in questions_file.read_text(encoding="utf-8").splitlines():
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#"):
            continue
        row = json.loads(trimmed)
        if row.get("reference_answer"):
            answers[row["id"]] = row["reference_answer"]
    rewrites_file = Path(__file__).resolve().parents[4] / "ts" / "labs" / "15" / "rewrites.json"
    payload = json.loads(rewrites_file.read_text(encoding="utf-8"))

    def quote(text: str) -> list[str]:
        return re.findall(r"[a-z0-9]+", text.lower())

    for question_id, entry in payload["questions"].items():
        gold = quote(answers.get(question_id, ""))
        question_words = f" {' '.join(quote(entry['question']))} "
        # A three-token gold phrase not already in the question is an
        # injected label; ordinary question vocabulary is not. Three tokens
        # catch a one-clause "hypothetical" quote.
        for position in range(len(gold) - 2):
            phrase = " ".join(gold[position : position + 3])
            if f" {phrase} " in question_words:
                continue
            assert phrase not in entry["multiQuery"].lower()
            assert phrase not in entry["hyde"].lower()
            # The instruction-following prompt holds the question only: no
            # gold answer may reach the model input either.
            assert phrase not in entry.get("hydePrompt", "").lower()


@pytest.mark.parametrize("mode", ["multi", "hyde", "both"])
def test_keeps_the_original_question_first_and_never_repeats_a_string(
    mode: str,
) -> None:
    rewritten = rewriteQuery(
        "Which platform service delivers webhooks?", {"mode": mode}
    )
    assert rewritten[0] == "Which platform service delivers webhooks?"
    assert len(set(rewritten)) == len(rewritten)
    if mode == "multi":
        assert len(rewritten) == 2
    if mode == "hyde":
        assert len(rewritten) == 2
    if mode == "both":
        assert len(rewritten) == 3


# ---------------------------------------------------------------------------
# checkpoint 5: the pipeline is compared with the recorded managed file search
# ---------------------------------------------------------------------------


def test_compares_on_the_same_held_out_split_and_the_same_k() -> None:
    comparison = compareWithManagedFileSearch()
    # Both sides are measured against the same twelve held-out questions.
    recording = loadManagedFileSearchRecording()
    assert recording["split"] == "test"
    assert recording["k"] == 5
    assert comparison["ours"] == evaluate({"split": "test", "k": 5})["after"]
    # The managed side is the recorded one, unchanged.
    assert comparison["managed"] == recording["managed"]
    # And the report says which side is ahead on nDCG.
    assert comparison["betterOn"] == (
        "ours"
        if comparison["ours"]["ndcg"] >= comparison["managed"]["ndcg"]
        else "managed"
    )
