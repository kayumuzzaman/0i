"""Exercise 27.3's tests. The TypeScript twin is in ``code/ts/exercises/27.3/tests/``.

The tickets and replies are written for the tests; the replies stand for a
teacher's typical mistakes and are not model output.
"""

from __future__ import annotations

from bookrun.target import load

ex = load("index")

GOOD = '{"category":"bug","priority":"P2","route":"engineering"}'
BUG = {"category": "bug", "priority": "P2", "route": "engineering"}


def ticket(tid: str, split: str = "train", body: str | None = None, labels: dict[str, str] | None = BUG) -> dict[str, object]:
    row: dict[str, object] = {"id": tid, "split": split, "subject": f"Subject {tid}", "body": body or f"Body of {tid}."}
    if labels is not None:
        row["labels"] = labels
    return row


def reasons(result: dict[str, list[dict[str, str]]]) -> dict[str, str]:
    return {d["id"]: d["reason"] for d in result["dropped"]}


def test_a_good_reply_becomes_one_prompt_completion_record() -> None:
    result = ex.build_distillation_set([ticket("T1")], [{"ticketId": "T1", "text": GOOD}])
    assert result["dropped"] == []
    [record] = result["kept"]
    assert [m["role"] for m in record["prompt"]] == ["system", "user"]
    assert record["prompt"][1]["content"] == "Subject: Subject T1\n\nBody of T1."
    assert record["completion"] == [{"role": "assistant", "content": GOOD}]


def test_fences_and_sentences_around_the_json_are_dropped_as_format() -> None:
    replies = [
        {"ticketId": "T1", "text": f"```json\n{GOOD}\n```"},
        {"ticketId": "T2", "text": f"Here you go: {GOOD}"},
    ]
    result = ex.build_distillation_set([ticket("T1"), ticket("T2")], replies)
    assert reasons(result) == {"T1": "format", "T2": "format"}


def test_unknown_keys_and_values_are_dropped_as_labels() -> None:
    replies = [
        {"ticketId": "T1", "text": '{"category":"bug","priority":"urgent","route":"engineering"}'},
        {"ticketId": "T2", "text": GOOD[:-1] + ',"reason":"looks like a bug"}'},
    ]
    result = ex.build_distillation_set([ticket("T1"), ticket("T2")], replies)
    assert reasons(result) == {"T1": "labels", "T2": "labels"}


def test_a_held_out_ticket_never_enters_the_set_however_good_the_reply() -> None:
    tickets = [ticket("V1", split="validation"), ticket("X1", split="test")]
    replies = [{"ticketId": "V1", "text": GOOD}, {"ticketId": "X1", "text": "not json"}]
    assert reasons(ex.build_distillation_set(tickets, replies)) == {"V1": "held-out", "X1": "held-out"}


def test_a_reply_that_contradicts_the_gold_labels_is_dropped_and_unlabelled_tickets_are_kept() -> None:
    tickets = [ticket("T1"), ticket("T2", labels=None)]
    wrong = '{"category":"bug","priority":"P1","route":"engineering"}'
    result = ex.build_distillation_set(tickets, [{"ticketId": "T1", "text": wrong}, {"ticketId": "T2", "text": wrong}])
    assert reasons(result) == {"T1": "disagrees"}
    assert len(result["kept"]) == 1


def test_the_first_good_copy_of_a_duplicate_is_kept() -> None:
    tickets = [ticket("T1", body="Export is  broken."), ticket("T2", body="export is broken."), ticket("T3", body="EXPORT is broken.")]
    tickets[1]["subject"] = tickets[2]["subject"] = tickets[0]["subject"]
    replies = [
        {"ticketId": "T1", "text": "no"},
        {"ticketId": "T2", "text": GOOD},
        {"ticketId": "T3", "text": GOOD},
    ]
    result = ex.build_distillation_set(tickets, replies)
    assert reasons(result) == {"T1": "format", "T3": "duplicate"}
    assert len(result["kept"]) == 1
