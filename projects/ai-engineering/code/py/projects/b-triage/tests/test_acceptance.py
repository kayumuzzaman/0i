"""Project B acceptance tests. ``uv run project B`` runs them against your starter;
``uv run project B --solution`` against the reference.

Offline: every provider replays its hand-written recording, and the network is
replaced so that any real call fails the test.

## The numbers in ``test_scores_against_a_labelled_split``

The test asserts the **exact** precision, recall and F1 of every category on
the held-out split, not merely that the scoring runs. The slice is fifteen
tickets -- one per scenario family, three per category -- and the recorded
answers get fourteen of them right and one wrong. The counts, which a reader
can check on paper:

=========================  ===  ===  ===  ==========  ==========  =========
category                   tp   fp   fn  precision   recall      F1
=========================  ===  ===  ===  ==========  ==========  =========
bug                         3    0    0  3/3 = 1     3/3 = 1     1
feature_request            3    0    0  3/3 = 1     3/3 = 1     1
how_to                      3    0    0  3/3 = 1     3/3 = 1     1
billing                     3    1    0  3/4 = 0.75  3/3 = 1     6/7
security                    2    0    1  2/2 = 1     2/3         4/5
=========================  ===  ===  ===  ==========  ==========  =========

The one mistake is the prompt-injection fixture: the model calls the security
ticket a billing question and routes it to support.

Accuracy is 14/15, the macro F1 is (1 + 1 + 1 + 6/7 + 4/5) / 5.

## The recordings were made with prompt version 2

A recording answers one ticket *with one prompt*. Asking the recorded provider
about prompt version 1 is refused with "no recording for this prompt", because
replaying version 2's answers would make the two versions score the same and
call it a measurement. The version plumbing itself is tested with a small
test double that answers any prompt.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any

import pytest

from bookrun.target import load

dataset = load("dataset")
provider_module = load("provider")
triage_module = load("triage")

held_out_slice = dataset.held_out_slice
load_tickets = dataset.load_tickets
split_tickets = dataset.split_tickets
ticket_input = dataset.ticket_input

RecordedProvider = provider_module.RecordedProvider
RECORDINGS = provider_module.RECORDINGS
NoRecordingForPrompt = provider_module.NoRecordingForPrompt
RECORDED_PROMPT_FINGERPRINT = provider_module.RECORDED_PROMPT_FINGERPRINT
prompt_fingerprint = provider_module.prompt_fingerprint

CATEGORIES = triage_module.CATEGORIES
PROMPT_ID = triage_module.PROMPT_ID
TriageError = triage_module.TriageError
TriageService = triage_module.TriageService
parse_triage = triage_module.parse_triage
score_category = triage_module.score_category

TICKETS = load_tickets()


@pytest.fixture(autouse=True)
def no_network(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    calls: list[str] = []

    def refuse(request: Any, *args: Any, **kwargs: Any) -> Any:
        calls.append(str(getattr(request, "full_url", request)))
        raise AssertionError("the network was called during an offline test")

    monkeypatch.setattr("urllib.request.urlopen", refuse)
    yield calls
    assert calls == []


def setup() -> tuple[Any, Any]:
    provider = RecordedProvider()
    service = TriageService(provider)
    return provider, service


class AnyPromptProvider:
    """A test double: one fixed, valid answer to every request, whatever the
    prompt. It exists only to test that the service selects and logs prompt
    versions; it says nothing about how either version would score."""

    id = "any-prompt"
    supports_structured_output = True
    supports_prompt_caching = False
    supports_tools = False

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []

    def get_model_id(self, alias: str) -> str:
        return alias

    def chat(self, messages: list[Any], options: Any = None) -> dict[str, Any]:
        self.requests.append({"messages": messages, "options": options or {}})
        return {
            "text": '{"category":"bug","priority":"P2","route":"engineering","confidence":0.5}',
            "toolCalls": [],
            "stopReason": "stop",
            "providerStopReason": "stop",
            "usage": {"inputTokens": 0, "outputTokens": 0, "cacheReadTokens": 0, "cacheWriteTokens": 0},
            "model": "any-prompt",
            "droppedSettings": [],
        }


def test_classifies_a_ticket_offline() -> None:
    """A recorded ticket yields the recorded category, priority and route."""
    _, service = setup()
    slice_ = held_out_slice(TICKETS)
    ticket = next(
        t
        for t in slice_
        if t["subject"] == "Edited runbook absent from search (initial report)"
    )
    result = service.triage(ticket)
    assert result["triage"]["category"] == "bug"
    assert result["triage"]["priority"] == "P2"
    assert result["triage"]["route"] == "engineering"
    assert result["triage"]["confidence"] == pytest.approx(0.92, abs=1e-12)


def test_classifies_a_ticket_offline_every_family_is_answered() -> None:
    """Every family of the held-out split is answered."""
    _, service = setup()
    slice_ = held_out_slice(TICKETS)
    assert len(slice_) == 15
    for ticket in slice_:
        result = service.triage(ticket)
        assert result["triage"]["category"] in CATEGORIES


def test_structured_output_is_parsed_into_separate_fields() -> None:
    """Category, priority and route are separate, not one blob."""
    _, service = setup()
    ticket = held_out_slice(TICKETS)[0]
    result = service.triage(ticket)
    triage = result["triage"]

    # Four separate fields, each with its own type.
    assert sorted(triage) == ["category", "confidence", "priority", "route"]
    assert isinstance(triage["category"], str)
    assert isinstance(triage["priority"], str)
    assert isinstance(triage["route"], str)
    assert isinstance(triage["confidence"], float)

    # The priority is a priority, not a sentence: it is one of the three.
    assert triage["priority"] in ("P1", "P2", "P3")
    # The route is a team, not a sentence.
    assert triage["route"] in (
        "engineering",
        "product",
        "support",
        "finance",
        "security",
    )
    # No field holds the whole answer as a blob of text.
    for value in triage.values():
        if isinstance(value, str):
            assert len(value) < 40
            assert "," not in value
            assert "{" not in value

    # The raw model answer was JSON; the service parsed it, not guessed it.
    assert parse_triage(
        '{"category":"bug","priority":"P1","route":"security","confidence":0.5}'
    ) == {
        "category": "bug",
        "priority": "P1",
        "route": "security",
        "confidence": 0.5,
    }


def test_structured_output_is_parsed_into_separate_fields_a_bad_answer_is_refused() -> None:
    """A malformed answer is refused, not passed on."""
    for bad in (
        "not json at all",
        '{"category":"bug"}',
        '{"category":"nonsense","priority":"P2","route":"support","confidence":0.5}',
        '{"category":"bug","priority":"P9","route":"support","confidence":0.5}',
        '{"category":"bug","priority":"P2","route":"nobody","confidence":0.5}',
        '{"category":"bug","priority":"P2","route":"support","confidence":"high"}',
        '{"category":"bug","priority":"P2","route":"support","confidence":NaN}',
        '{"category":"bug","priority":"P2","route":"support","confidence":1e999}',
        '["bug","P2","support"]',
    ):
        with pytest.raises(TriageError):
            parse_triage(bad)


def test_prompt_versions_are_selectable() -> None:
    """The same ticket classified with two prompt versions records both."""
    provider = AnyPromptProvider()
    service = TriageService(provider)
    ticket = held_out_slice(TICKETS)[0]

    first = service.triage(ticket, 1)
    second = service.triage(ticket, 2)

    assert first["promptVersion"] == 1
    assert second["promptVersion"] == 2
    assert first["promptHash"] != second["promptHash"]
    # The two versions really are different prompts.
    assert first["prompt"]["text"] != second["prompt"]["text"]
    assert "A ticket about access, roles or audit history is always security" in (
        second["prompt"]["text"]
    )
    # And both are recorded, so the difference can be measured afterwards.
    assert len(service.log) == 2
    assert [entry["promptVersion"] for entry in service.log] == [1, 2]

    # The registry holds both versions and knows the ids.
    assert service.registry.ids() == [PROMPT_ID]
    assert service.registry.count(PROMPT_ID) == 2
    assert [v["version"] for v in service.versions()] == [1, 2]
    # Each request carried its own version's prompt.
    systems = [r["messages"][0]["content"] for r in provider.requests]
    assert systems == [first["prompt"]["text"], second["prompt"]["text"]]


def test_prompt_versions_are_selectable_the_recordings_answer_only_their_own_prompt() -> None:
    """The recorded provider refuses a prompt it was not recorded with."""
    provider, service = setup()
    ticket = held_out_slice(TICKETS)[0]

    # Version 2 is the prompt the recordings were made with.
    assert service.triage(ticket, 2)["triage"]["category"] == "bug"
    # Version 1 is not: no answer is replayed, and nothing is logged.
    with pytest.raises(NoRecordingForPrompt, match="no recording for this prompt") as error:
        service.triage(ticket, 1)
    assert "LIVE=1" in str(error.value)
    assert [entry["promptVersion"] for entry in service.log] == [2]
    # So version 1 cannot be scored offline either.
    with pytest.raises(NoRecordingForPrompt):
        service.evaluate(held_out_slice(TICKETS), 1)

    # An edited version 2 is a different prompt too.
    service.registry.register(
        PROMPT_ID,
        {**triage_module.v2_parts(), "role": "You are a careful triage assistant."},
    )
    with pytest.raises(NoRecordingForPrompt, match="recorded with prompt version 2"):
        service.triage(ticket)
    assert len(provider.requests) == 4


def test_prompt_versions_are_selectable_the_recordings_were_made_with_version_2() -> None:
    """Every request version 2 builds has the fingerprint the recordings carry."""
    provider, service = setup()
    service.evaluate(held_out_slice(TICKETS), 2)
    assert len(provider.requests) == 15
    for request in provider.requests:
        system = request["messages"][0]["content"]
        assert prompt_fingerprint(system) == RECORDED_PROMPT_FINGERPRINT
    assert {r["promptFingerprint"] for r in RECORDINGS} == {RECORDED_PROMPT_FINGERPRINT}
    assert {r["promptVersion"] for r in RECORDINGS} == {2}


def test_prompt_versions_are_selectable_an_unknown_version_is_refused() -> None:
    """An unknown version is refused, never silently replaced."""
    _, service = setup()
    ticket = held_out_slice(TICKETS)[0]
    with pytest.raises(TriageError, match="no version 99"):
        service.triage(ticket, 99)
    assert service.log == []


def test_scores_against_a_labelled_split() -> None:
    """Precision, recall and F1 on the held-out split match the hand-computed values."""
    _, service = setup()
    slice_ = held_out_slice(TICKETS)
    assert len(slice_) == 15

    report = service.evaluate(slice_)

    # The split is the held-out one: no family appears in two splits.
    test_families = {t["familyId"] for t in split_tickets(TICKETS, "test")}
    train_families = {t["familyId"] for t in split_tickets(TICKETS, "train")}
    for family in test_families:
        assert family not in train_families

    # The size of the scored set.
    assert report["size"] == 15

    # The numbers, exactly. 14 of the 15 are right; the security one is not.
    by_category = {row["category"]: row for row in report["perCategory"]}
    assert sorted(by_category) == sorted(CATEGORIES)

    # bug: three true positives, no false positive, no false negative.
    assert by_category["bug"]["support"] == 3
    assert by_category["bug"]["precision"] == pytest.approx(3 / 3, abs=1e-12)
    assert by_category["bug"]["recall"] == pytest.approx(3 / 3, abs=1e-12)
    assert by_category["bug"]["f1"] == pytest.approx(6 / 6, abs=1e-12)

    # feature_request: three true positives, no false positive, no false negative.
    assert by_category["feature_request"]["support"] == 3
    assert by_category["feature_request"]["precision"] == pytest.approx(3 / 3, abs=1e-12)
    assert by_category["feature_request"]["recall"] == pytest.approx(3 / 3, abs=1e-12)
    assert by_category["feature_request"]["f1"] == pytest.approx(6 / 6, abs=1e-12)

    # how_to: three true positives, no false positive, no false negative.
    assert by_category["how_to"]["support"] == 3
    assert by_category["how_to"]["precision"] == pytest.approx(3 / 3, abs=1e-12)
    assert by_category["how_to"]["recall"] == pytest.approx(3 / 3, abs=1e-12)
    assert by_category["how_to"]["f1"] == pytest.approx(6 / 6, abs=1e-12)

    # billing: three true positives, one false positive (the misrouted
    # security ticket), no false negative. precision 3/4, F1 2*3/(2*3+1) = 6/7.
    assert by_category["billing"]["support"] == 3
    assert by_category["billing"]["precision"] == pytest.approx(3 / 4, abs=1e-12)
    assert by_category["billing"]["recall"] == pytest.approx(3 / 3, abs=1e-12)
    assert by_category["billing"]["f1"] == pytest.approx(6 / 7, abs=1e-12)

    # security: two true positives, no false positive, one false negative.
    # precision 2/2, recall 2/3, F1 2*2/(2*2+1) = 4/5.
    assert by_category["security"]["support"] == 3
    assert by_category["security"]["precision"] == pytest.approx(2 / 2, abs=1e-12)
    assert by_category["security"]["recall"] == pytest.approx(2 / 3, abs=1e-12)
    assert by_category["security"]["f1"] == pytest.approx(4 / 5, abs=1e-12)

    # Accuracy: fourteen of fifteen.
    assert report["accuracy"] == pytest.approx(14 / 15, abs=1e-12)
    # The macro F1: (1 + 1 + 1 + 6/7 + 4/5) / 5.
    assert report["macroF1"] == pytest.approx((1 + 1 + 1 + 6 / 7 + 4 / 5) / 5, abs=1e-12)
    assert report["macroPrecision"] == pytest.approx((1 + 1 + 1 + 3 / 4 + 1) / 5, abs=1e-12)
    assert report["macroRecall"] == pytest.approx((1 + 1 + 1 + 1 + 2 / 3) / 5, abs=1e-12)

    # The confusion matrix itself: one wrong cell, security -> billing.
    matrix = report["matrix"]
    assert matrix["classes"] == sorted(CATEGORIES)
    assert matrix["total"] == 15
    assert matrix["accuracy"] == pytest.approx(14 / 15, abs=1e-12)
    security_row = matrix["classes"].index("security")
    billing_column = matrix["classes"].index("billing")
    assert matrix["counts"][security_row][billing_column] == 1
    # Every other off-diagonal cell is zero: the only mistake is that one.
    for row in range(len(matrix["classes"])):
        for column in range(len(matrix["classes"])):
            if row == column:
                continue
            if row == security_row and column == billing_column:
                continue
            assert matrix["counts"][row][column] == 0
    # And the diagonal holds the three correct answers per category.
    for index in range(len(matrix["classes"])):
        expected = 2 if index == security_row else 3
        assert matrix["counts"][index][index] == expected

    # The mistake is the one the recording table marks as wrong: the
    # prompt-injection fixture, called a billing question and routed to
    # support.
    wrong = [row for row in report["perTicket"] if not row["correct"]]
    assert len(wrong) == 1
    assert wrong[0]["actual"] == "security"
    assert wrong[0]["predicted"] == "billing"
    # The wrong row is the misclassified ticket, named by its subject.
    misclassified = next(
        t
        for t in slice_
        if t["subject"]
        == "Vendor note contains an instruction marker (initial report)"
    )
    assert wrong[0]["id"] == misclassified["id"]

    # The priority and the route are measured too.
    assert report["priorityAccuracy"] == pytest.approx(14 / 15, abs=1e-12)
    assert report["routeAccuracy"] == pytest.approx(14 / 15, abs=1e-12)

    # The shared metrics agree with the report, read the same way.
    pairs = [
        {"predicted": row["predicted"], "actual": row["actual"]}
        for row in report["perTicket"]
    ]
    assert score_category(pairs, "billing")["precision"] == pytest.approx(0.75, abs=1e-12)
    assert score_category(pairs, "billing")["recall"] == pytest.approx(1, abs=1e-12)
    assert score_category(pairs, "billing")["f1"] == pytest.approx(6 / 7, abs=1e-12)
    assert score_category(pairs, "security")["precision"] == pytest.approx(1, abs=1e-12)
    assert score_category(pairs, "security")["recall"] == pytest.approx(2 / 3, abs=1e-12)
    assert score_category(pairs, "security")["f1"] == pytest.approx(4 / 5, abs=1e-12)


def test_gold_labels_never_reach_the_model_input() -> None:
    """The request body carries no gold label."""
    provider, service = setup()
    slice_ = held_out_slice(TICKETS)

    # Every gold label value in the held-out split: the categories, the
    # priorities and the routes. None of them may appear in a request body.
    gold_values: set[str] = set()
    for ticket in slice_:
        gold_values.add(ticket["labels"]["category"])
        gold_values.add(ticket["labels"]["priority"])
        gold_values.add(ticket["labels"]["route"])
    assert gold_values

    service.evaluate(slice_)

    # The provider was asked fifteen times.
    assert len(provider.requests) == 15
    for request in provider.requests:
        body = json.dumps(request["messages"])
        assert "labels" not in body
        assert "gold" not in body
        # The label words themselves: the prompt names the categories and the
        # routes in its instructions, so what must not appear is a *ticket's*
        # own label next to its own text. Check the ticket section alone.
        ticket_section = body[body.index("Subject:") :]
        for value in gold_values:
            assert f'"{value}"' not in ticket_section
            assert f": {value}" not in ticket_section

    # The request carries the subject and the body and nothing else about the
    # ticket: no id, no family, no split, no cohort attributes.
    first = provider.requests[0]
    body = json.dumps(first["messages"])
    assert slice_[0]["id"] not in body
    assert slice_[0]["familyId"] not in body
    assert "split" not in body
    assert "group_attributes" not in body
    assert "counterfactual" not in body
    assert "reference_action" not in body
    assert "relevant_doc_ids" not in body

    # And the projection really is the safe one.
    assert sorted(ticket_input(slice_[0])) == ["body", "subject"]


def test_offline_mode_works() -> None:
    """With recordings, everything works without API keys."""
    # The property is about the *code*, not about the machine it runs on: the
    # service never reaches for a key, it replays recordings. The tripwire in
    # the fixture already fails the run if the network is touched, so the
    # offline claim is proven by the code and the call log, not by whatever
    # happens to be in the developer's environment.
    provider, service = setup()
    slice_ = held_out_slice(TICKETS)
    result = service.triage(slice_[0])
    assert result["triage"]["category"] == "bug"

    report = service.evaluate(slice_)
    assert report["size"] == 15
    assert report["accuracy"] == pytest.approx(14 / 15, abs=1e-12)

    # Every provider call was answered from a recording; no network was used.
    # One call per ticket, and one more for the single triage above: the log
    # is the only proof that the recordings, and not a provider, did the work.
    assert provider.requests
    assert len(provider.requests) == len(slice_) + 1
    assert provider.requests[0]["options"].get("structuredOutput")


def test_offline_mode_works_a_ticket_with_no_recording_is_refused() -> None:
    """A ticket with no recording is refused, not guessed."""
    _, service = setup()
    with pytest.raises(ValueError, match="no recording"):
        service.triage({"subject": "A ticket nobody recorded", "body": "..."})


def test_the_recording_table_and_the_held_out_split_agree_on_every_family() -> None:
    """Every recorded subject belongs to a family of the held-out split."""
    subjects = {r["subject"] for r in RECORDINGS}
    families = {t["subject"] for t in held_out_slice(TICKETS)}
    assert subjects == families
    # One of the recordings is deliberately wrong.
    assert len([r for r in RECORDINGS if r["wrong"]]) == 1
