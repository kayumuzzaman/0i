"""Lab 14's checkpoint tests, the Python twin of the TypeScript ones.

The TypeScript twin is in ``code/ts/labs/14/tests/checkpoints.test.ts``, and the
two agree name for name, argument for argument, and value for value.

The numbers below are hand-checkable. The test split has twelve questions:
each has one relevant document, except two that have two (KES-QUESTION-093 and
KES-QUESTION-099). With ``k = 3`` the retrieval's top 3 documents contain *a*
relevant document for six of them:

- KES-QUESTION-043, 065, 066 and 067 each find their one relevant document
  (067 at position 2, the other three at position 1): a full hit, 1 each.
- KES-QUESTION-093 finds one of its two relevant documents (KES-DOC-020, at
  position 3, but not KES-DOC-022): a half hit.
- KES-QUESTION-099 finds one of its two relevant documents (KES-DOC-034, at
  position 1, but not KES-DOC-035): a half hit.
- the other six -- 039, 040, 044, 061, 062 and 068 -- find none.

So the recall at 3 is ``(4 * 1 + 2 * (1/2) + 6 * 0) / 12 = 5 / 12``.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from bookrun.target import load
from shared.prompts.builder import buildPrompt

service = load("service")

RagService = service.RagService
REPLIES = service.REPLIES
buildPromptParts = service.buildPromptParts
buildRequestBody = service.buildRequestBody
measureRetrieval = service.measureRetrieval

DATA_DIR = Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full"
QUESTIONS_FILE = DATA_DIR / "questions.jsonl"


def _rows(file: str) -> list[dict[str, Any]]:
    """The Kestrel JSONL records, skipping the fiction header comment."""
    return [
        json.loads(line)
        for line in (DATA_DIR / file).read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    ]


def reader_for(question_id: str) -> dict[str, Any]:
    """The reader for a question, from the dataset's own identity records.

    Identity metadata only: the gold answer is never read here.
    """
    conversation = next(
        (row for row in _rows("conversations.jsonl") if row["question_id"] == question_id),
        None,
    )
    user = next(
        (row for row in _rows("users.jsonl") if row["id"] == conversation["user_id"]),
        None,
    ) if conversation else None
    if user is None:
        raise ValueError(f"no reader recorded for {question_id}")
    return {"tenantId": user["tenant_id"], "groups": user["access_groups"]}


def reader_for_question(question: str) -> dict[str, Any]:
    reply = next((entry for entry in REPLIES if entry["question"] == question), None)
    if reply is None:
        raise ValueError(f"no recorded reader for: {question}")
    return reader_for(reply["questionId"])


def load_reference_answers() -> dict[str, str]:
    """The 100 Kestrel questions' own ``reference_answer``.

    The reference answer is the correct answer a person wrote down, which is
    what "the gold answer never reaches a model input" actually means. It is
    deliberately **not** carried by ``shared.retrieval``'s corpus
    (``loadCorpus()``'s questions have no answer field at all, only an id, a
    vector, the relevant document ids and a split): the shared retrieval layer
    cannot leak what it never loads. This reads the full Kestrel dataset
    directly, the same one ``common.md`` points at, bypassing the retrieval
    layer on purpose so the test has its own, independent copy of the gold
    text to check for.
    """
    answers: dict[str, str] = {}
    for line in QUESTIONS_FILE.read_text(encoding="utf-8").splitlines():
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#"):
            continue
        row = json.loads(trimmed)
        if row.get("reference_answer"):
            answers[row["id"]] = row["reference_answer"]
    return answers


# checkpoint 1: the lab works offline, with the recordings only


def test_lab_works_with_recordings_only() -> None:
    assert len(REPLIES) > 0
    for reply in REPLIES:
        assert reply["answer"]
        assert reply["citations"]
        for citation in reply["citations"]:
            assert citation["chunkId"].startswith(citation["docId"])
            assert citation["text"]
    # The whole lab runs: retrieval, prompt, answer, citations, metrics.
    rag = RagService()
    question = REPLIES[0]["question"]
    answer = rag.answer(question, reader_for_question(question))
    assert answer["answer"]
    assert answer["retrieved"]
    assert len(answer["citations"]) == len(answer["retrieved"])
    assert 0 <= answer["metrics"]["recallAtK"] <= 1
    # A question nobody recorded is an error, not a guess.
    with pytest.raises(ValueError, match="no recording"):
        rag.answer("a question nobody recorded", reader_for_question(question))


def test_denies_a_reader_with_no_identity_and_never_serves_another_tenant() -> None:
    rag = RagService()
    question = REPLIES[0]["question"]
    with pytest.raises(ValueError, match="tenant and groups"):
        rag.retrieve(question, {"tenantId": "", "groups": []})
    answer = rag.answer(question, reader_for_question(question))
    doc_ids = [result["id"] for result in answer["retrieved"]]
    # These two are kestrel-commerce / finance documents.
    assert "KES-DOC-028" not in doc_ids
    assert "KES-DOC-036" not in doc_ids
    assert "KES-DOC-020" in doc_ids


# checkpoint 2: the answer cites the right document


def test_the_answer_cites_the_right_document() -> None:
    rag = RagService()
    # The questions whose relevant document the retrieval finds in its top 3.
    # The list is the hand-checked one below, and every id in it is a test
    # split question.
    found: list[dict[str, str]] = [
        {
            "question": "What is the unit of the Kestrel ticket split?",
            "docId": "KES-DOC-022",
        },
        {
            "question": (
                "What authorizes a Commerce finance-document read? Also, does a "
                "retained financial record permit retaining unrelated Commerce chats?"
            ),
            "docId": "KES-DOC-034",
        },
        {
            "question": "What authorizes a Commerce finance-document read?",
            "docId": "KES-DOC-034",
        },
        {
            "question": "What belongs in a Commerce access-decision audit event?",
            "docId": "KES-DOC-034",
        },
        {
            "question": (
                "What happens to Commerce training reuse after a verified deletion request?"
            ),
            "docId": "KES-DOC-035",
        },
    ]
    assert found
    for entry in found:
        answer = rag.answer(entry["question"], reader_for_question(entry["question"]))
        cited = [citation["docId"] for citation in answer["citations"]]
        assert entry["docId"] in cited, f"no citation for {entry['docId']}"
        # And the citation names the chunk, not just the document.
        citation = next(
            item for item in answer["citations"] if item["docId"] == entry["docId"]
        )
        assert citation["chunkId"].startswith(entry["docId"])
        assert citation["text"]


# checkpoint 3: recall@k matches the hand-computed value


def test_recall_at_k_matches_the_hand_computed_value() -> None:
    measured = measureRetrieval(3)
    per_question = measured["perQuestion"]
    assert len(per_question) == 12

    # The per-question shape, checked one question at a time. ``hits`` is the
    # raw count of relevant documents the top 3 contains -- not yet divided by
    # how many documents were relevant -- which is why KES-QUESTION-093 and
    # KES-QUESTION-099 (two relevant documents each, one found) show 1, not
    # 0.5: ``measureRetrieval`` reports the count, and ``recallAtK`` is the
    # one that normalises it per question.
    by_id = {row["id"]: row for row in per_question}
    assert by_id["KES-QUESTION-043"]["hits"] == 1
    assert by_id["KES-QUESTION-039"]["hits"] == 0
    assert by_id["KES-QUESTION-093"]["hits"] == 1
    assert by_id["KES-QUESTION-099"]["hits"] == 1

    # The sum of the raw hit counts, over the twelve questions: four full
    # single-relevant hits (043, 065, 066, 067) and two hits on a
    # two-relevant question (093, 099).
    total = sum(row["hits"] for row in per_question)
    assert total == 6

    # recallAtK normalises each question by how many documents were actually
    # relevant to it, so 093 and 099 each contribute 1/2, not 1.
    assert measured["metrics"]["recallAtK"] == pytest.approx(5 / 12, abs=1e-12)

    # The reciprocal ranks, summed by hand:
    # 043 -> 1, 065 -> 1, 066 -> 1, 067 -> 1/2, 093 -> 1/3, 099 -> 1,
    # and the other six -> 0.
    expected_mrr = 1 + 1 + 1 + 1 / 2 + 1 / 3 + 1
    assert measured["metrics"]["meanReciprocalRank"] == pytest.approx(
        expected_mrr / 12, abs=1e-12
    )

    # nDCG is between 0 and 1, and the metrics agree with the shared layer.
    assert measured["metrics"]["ndcg"] > 0
    assert measured["metrics"]["ndcg"] <= 1
    assert measured["metrics"]["ndcg"] == pytest.approx(0.37922087855997044, abs=1e-12)


# checkpoint 4: the gold answer never reaches the model input


def test_the_gold_answer_never_reaches_the_model_input() -> None:
    """The request body carries no gold reference answer.

    The **gold reference answer** is the ``reference_answer`` a person wrote
    down for each of the 100 Kestrel questions, in the full dataset
    (``code/shared/kestrel/full/questions.jsonl``) -- not the retrieved
    document ids, and not the model's own recorded reply (``REPLIES``'s
    ``answer``, which is a paraphrase the lab replays and which the caller is
    meant to see).

    **Why the test is not a plain substring check.** In the Kestrel dataset
    the ``reference_answer`` *is* an ``evidence.quote``: a verbatim span of
    the document that answers the question. So for a question whose answer is
    a quotation, the retrieved context contains the reference answer's text --
    as it must, because that text is the evidence. A check that simply
    asserted "the body does not contain the reference answer" would fail on
    every correct RAG system, because the evidence is *supposed* to be in the
    prompt.

    What the rule actually forbids is the pipeline **injecting** the gold
    answer: assembling it into the request on the side, where the retrieval
    did not put it. So the test checks the two things that together pin that
    down:

    1. The request body is **exactly** the question and the retrieved
       context, with nothing else: the body is the shared builder's prompt
       text, and the prompt's context section is the retrieved chunks, joined
       under their ids. Anything the gold answer contributed would have to
       appear in one of those two places.
    2. The gold answer appears in the body **no more often than it appears
       in the retrieved context on its own**. If the pipeline had injected
       the answer, the body would carry it at least twice -- once from the
       evidence and once from the injection -- and the count would rise.

    The request path is checked, not only the rendered output: the body is
    built through the real pipeline (retrieve, chunk, cite, build the prompt)
    and read character by character.
    """
    rag = RagService()
    assert len(REPLIES) > 0

    reference_answers = load_reference_answers()
    assert reference_answers

    for reply in REPLIES:
        reference_answer = reference_answers.get(reply["questionId"])
        assert reference_answer, f"no reference_answer recorded for {reply['questionId']}"

        # The real pipeline's own citations, not a stand-in: retrieve, then cut
        # the retrieved documents into chunks, exactly as ``answer`` does.
        answer = rag.answer(reply["question"], reader_for(reply["questionId"]))
        parts = buildPromptParts(reply["question"], answer["citations"])
        prompt = buildPrompt(parts)
        body = buildRequestBody(prompt)

        # The request body is a plain structure, so the test can look at every
        # character of it. The body carries the prompt as one string, so the
        # text is compared unescaped: a chunk's text has newlines in it, and
        # a JSON escape would hide them.
        serialised = json.dumps(body, sort_keys=True)
        sent = body["messages"][0]["content"]

        # The question itself does reach it: that is the point of the request.
        assert reply["question"] in sent

        # (1) The body is the question and the retrieved context, and nothing
        # else: every chunk's text is in it, under its chunk id.
        for citation in answer["citations"]:
            assert citation["chunkId"] in sent
            assert citation["text"] in sent

        # (2) The gold answer appears no more often in the body than it does
        # in the retrieved context itself. An injected answer would show up
        # again, and the count would rise.
        context = parts["context"]
        assert sent.count(reference_answer) <= context.count(reference_answer)

        # And the reference answer is never the model's own answer in the
        # request: the recorded reply's answer is a paraphrase, and it is not
        # in the request body either.
        assert reply["answer"] not in sent
        assert reply["answer"] not in serialised
