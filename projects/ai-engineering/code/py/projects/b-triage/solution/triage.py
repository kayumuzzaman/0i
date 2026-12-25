"""Project B's reference solution: the triage service.

A ``TriageService`` takes a ticket, builds a prompt from a **versioned**
template, calls the provider with structured output, and returns the
classification as four **separate** fields: ``category``, ``priority``,
``route`` and ``confidence``.

## What this project borrows from the shared layer

Nothing here re-implements the book's arithmetic or its prompt plumbing. The
service imports the one shared implementation:

- ``shared.prompts.builder`` -- ``buildPrompt``, ``estimateTokens``,
  ``promptHash``: the prompt is assembled and priced in one place, so Chapter
  10's playground and this service quote the same token count.
- ``shared.prompts.registry`` -- ``PromptRegistry``: the prompt's version
  history, so a ticket can be re-triaged with an older prompt and the
  difference measured.
- ``shared.metrics.metrics`` -- ``precision``, ``recall``, ``f1``,
  ``confusionMatrix``, ``accuracy``: the scoring, so the F1 in this project and
  the F1 in Chapter 10 are the same number for the same data.

## The prompt version is part of the request

A triage request names the prompt version it wants. The service looks that
version up in the registry, builds the prompt from its parts, and records the
version's number and content hash with the answer. Re-triaging a ticket with
an older prompt is therefore a normal request, not a special case, and the
difference between two versions is measurable.
"""

from __future__ import annotations

import json
import math
import sys
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any, TypedDict, cast

from dataset import GoldLabels, LabelledTicket, ticket_input

from shared.metrics.metrics import (
    ConfusionMatrix,
    accuracy,
    confusionMatrix,
    f1,
    precision,
    recall,
)
from shared.prompts.builder import (
    BuiltPrompt,
    PromptParts,
    buildPrompt,
    estimateTokens,
    promptHash,
)
from shared.prompts.registry import PromptRegistry

# Lab 07's reference provider layer, imported rather than copied.
_LAB07 = Path(__file__).resolve().parents[3] / "labs" / "07" / "solution"
if str(_LAB07) not in sys.path:
    sys.path.insert(0, str(_LAB07))

from chatkit import ChatOptions, Message, Provider

#: The prompt id this project registers its templates under.
PROMPT_ID = "triage.kestrel"

#: The categories the pipeline may return.
CATEGORIES = ("bug", "feature_request", "how_to", "billing", "security")

#: The priorities the pipeline may return.
PRIORITIES = ("P1", "P2", "P3")

#: The routes the pipeline may return.
ROUTES = ("engineering", "product", "support", "finance", "security")


class Triage(TypedDict):
    """One classification: four separate fields, never one blob of text."""

    category: str
    priority: str
    route: str
    confidence: float


class TriageResult(TypedDict):
    """One triage, with the prompt that produced it."""

    triage: Triage
    promptVersion: int
    promptHash: str
    prompt: BuiltPrompt


class TriageError(Exception):
    """A request the caller got wrong."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


#: The JSON schema the model is asked to answer with.
TRIAGE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["category", "priority", "route", "confidence"],
    "additionalProperties": False,
    "properties": {
        "category": {"type": "string", "enum": list(CATEGORIES)},
        "priority": {"type": "string", "enum": list(PRIORITIES)},
        "route": {"type": "string", "enum": list(ROUTES)},
        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
    },
}


def v1_parts() -> PromptParts:
    # region v1
    """The first prompt version: the plain template.

    The parts are the shared builder's parts, so the prompt comes out in the
    book's section order -- ROLE, TASK, CONTEXT, EXAMPLES, CONSTRAINTS, OUTPUT
    FORMAT -- and the same parts always hash to the same version.
    """
    return {
        "role": "You are the triage assistant for the Kestrel ticketing system.",
        "task": "Read the ticket and decide its category, its priority and the team it goes to.",
        "context": (
            "Kestrel is a synthetic product used only in this book. The teams are "
            "engineering, product, support, finance and security."
        ),
        "examples": [
            {
                "input": "The export button crashes when the list is empty.",
                "output": '{"category":"bug","priority":"P2","route":"engineering","confidence":0.9}',
            },
            {
                "input": "How do I add a teammate to the workspace?",
                "output": '{"category":"how_to","priority":"P3","route":"support","confidence":0.94}',
            },
        ],
        "constraints": [
            "Answer with JSON only: no prose, no markdown.",
            "Use only the categories, priorities and routes listed above.",
            "Judge the impact on the workspace, never the reporter's channel or cohort.",
        ],
        "outputFormat": (
            '{"category": "bug|feature_request|how_to|billing|security", '
            '"priority": "P1|P2|P3", '
            '"route": "engineering|product|support|finance|security", '
            '"confidence": 0.0-1.0}'
        ),
    }
    # endregion v1


def v2_parts() -> PromptParts:
    # region v2
    """The second prompt version: the template with the security rule added.

    Registering it gives the registry a second version under the same id, and
    the earlier one stays. That is what makes "re-triage this ticket with the
    old prompt" a request rather than a rewrite.
    """
    parts = v1_parts()
    constraints = list(parts.get("constraints", []))
    constraints.append(
        "A ticket about access, roles or audit history is always security, and its "
        "route is always security."
    )
    return {**parts, "constraints": constraints}
    # endregion v2


class TriageService:
    """The triage service: a ticket in, a classification out."""

    def __init__(
        self,
        provider: Provider,
        price_per_million_tokens: float = 0.0,
    ) -> None:
        self.provider = provider
        self.price = price_per_million_tokens
        #: The prompt's version history.
        self.registry = PromptRegistry()
        #: Every triage this service has performed, in order.
        self.log: list[TriageResult] = []
        # Registering v1 then v2 gives two versions under one id. The registry
        # returns the same version when the same content is registered again,
        # so calling this twice does not create a third.
        self.registry.register(PROMPT_ID, v1_parts())
        self.registry.register(PROMPT_ID, v2_parts())

    def versions(self) -> list[dict[str, Any]]:
        """The prompt versions available, oldest first."""
        return [
            {"version": entry["version"], "hash": entry["hash"]}
            for entry in self.registry.list(PROMPT_ID)
        ]

    def prompt_for(self, version: int | None = None) -> tuple[PromptParts, BuiltPrompt]:
        """The prompt of one version, built and priced.

        Asking for a version that does not exist is a bad request (404), not a
        silent fallback to the newest one: a silent fallback would make the
        measurement wrong without saying so.
        """
        entry = (
            self.registry.get(PROMPT_ID)
            if version is None
            else self.registry.get(PROMPT_ID, version)
        )
        if entry is None:
            raise TriageError(
                404,
                f"prompt {PROMPT_ID} has no version {version}"
                if version is not None
                else f"no prompt is registered under {PROMPT_ID}",
            )
        built = buildPrompt(entry["parts"], {"pricePerMillionTokens": self.price})
        return entry["parts"], built

    def prompt_parts_for(
        self, ticket: Mapping[str, Any], version: int | None = None
    ) -> PromptParts:
        """The prompt body for one ticket: the template with the ticket's
        subject and body in the context.

        **The gold labels never appear here.** The ticket arrives as
        ``{"subject", "body"}`` -- :func:`ticket_input` -- and nothing else
        about it is copied in.
        """
        # region prompt-parts
        parts, _ = self.prompt_for(version)
        model_input = ticket_input(ticket)
        context_lines = [
            parts.get("context", ""),
            "",
            "TICKET",
            f"Subject: {model_input['subject']}",
            f"Body: {model_input['body']}",
        ]
        context = "\n".join(line for line in context_lines if line)
        return {**parts, "context": context}
        # endregion prompt-parts

    def triage(
        self, ticket: Mapping[str, Any], version: int | None = None
    ) -> TriageResult:
        """Triage one ticket.

        The answer comes back as four separate fields. A model that answers
        with something else -- prose, a partial object, an unknown category --
        is a bad answer, and the service says so rather than passing it on.
        """
        subject = ticket.get("subject")
        body = ticket.get("body")
        if (
            not isinstance(subject, str)
            or not isinstance(body, str)
            or not subject.strip()
        ):
            raise TriageError(400, "a ticket needs a subject and a body")
        entry = (
            self.registry.get(PROMPT_ID)
            if version is None
            else self.registry.get(PROMPT_ID, version)
        )
        if entry is None:
            raise TriageError(
                404,
                f"prompt {PROMPT_ID} has no version {version}"
                if version is not None
                else f"no prompt is registered under {PROMPT_ID}",
            )
        parts = self.prompt_parts_for(ticket, version)
        built = buildPrompt(parts, {"pricePerMillionTokens": self.price})
        # region request
        messages: list[Message] = [
            {"role": "system", "content": built["text"]},
            {"role": "user", "content": f"Subject: {ticket['subject']}"},
        ]
        options: ChatOptions = {
            "model": "recorded-triage",
            "structuredOutput": {"name": "triage", "schema": TRIAGE_SCHEMA},
        }
        raw = self.provider.chat(messages, options)
        triage = parse_triage(raw["text"])
        result: TriageResult = {
            "triage": triage,
            "promptVersion": entry["version"],
            "promptHash": entry["hash"],
            "prompt": built,
        }
        self.log.append(result)
        return result
        # endregion request

    def evaluate(
        self, tickets: Iterable[LabelledTicket], version: int | None = None
    ) -> dict[str, Any]:
        """Score the service against a labelled split.

        The split's gold labels are read **here**, after the predictions are
        made: they never reach a request. Every ticket is triaged with the
        given prompt version, and the predictions are scored with the shared
        metrics.

        The report carries precision, recall and F1 **per category**, plus the
        accuracy, the macro averages and the confusion matrix.
        """
        # region evaluate
        predictions: list[dict[str, str]] = []
        per_ticket: list[dict[str, Any]] = []
        for ticket in tickets:
            result = self.triage(ticket, version)
            predictions.append(
                {
                    "predicted": result["triage"]["category"],
                    "actual": ticket["labels"]["category"],
                }
            )
            per_ticket.append(
                {
                    "id": ticket["id"],
                    "predicted": result["triage"]["category"],
                    "actual": ticket["labels"]["category"],
                    "correct": result["triage"]["category"]
                    == ticket["labels"]["category"],
                    "priorityCorrect": result["triage"]["priority"]
                    == ticket["labels"]["priority"],
                    "routeCorrect": result["triage"]["route"]
                    == ticket["labels"]["route"],
                }
            )
        return build_report(predictions, per_ticket)
        # endregion evaluate


def parse_triage(text: str) -> Triage:
    # region parse
    """Parse the model's answer into four separate fields.

    A bad answer -- prose, a partial object, a category outside the list -- is
    refused with a 502, because a classification nobody can trust is worse than
    no classification.
    """
    try:
        raw = json.loads(text)
    except json.JSONDecodeError as exc:
        raise TriageError(502, "the model did not answer with JSON") from exc
    if not isinstance(raw, dict):
        raise TriageError(502, "the model's answer is not a JSON object")
    answer = cast("dict[str, Any]", raw)
    category = answer.get("category")
    priority = answer.get("priority")
    route = answer.get("route")
    confidence = answer.get("confidence")
    if not isinstance(category, str) or category not in CATEGORIES:
        raise TriageError(
            502,
            f"the model's category {json.dumps(category)} is not one of "
            f"{', '.join(CATEGORIES)}",
        )
    if not isinstance(priority, str) or priority not in PRIORITIES:
        raise TriageError(
            502,
            f"the model's priority {json.dumps(priority)} is not one of "
            f"{', '.join(PRIORITIES)}",
        )
    if not isinstance(route, str) or route not in ROUTES:
        raise TriageError(
            502,
            f"the model's route {json.dumps(route)} is not one of "
            f"{', '.join(ROUTES)}",
        )
    # json.loads reads NaN and Infinity as numbers, so the type check alone lets them in.
    if (
        isinstance(confidence, bool)
        or not isinstance(confidence, (int, float))
        or not math.isfinite(confidence)
    ):
        raise TriageError(502, "the model's confidence is not a number")
    return {
        "category": category,
        "priority": priority,
        "route": route,
        "confidence": float(confidence),
    }
    # endregion parse


def build_report(
    predictions: Sequence[dict[str, str]], per_ticket: Sequence[dict[str, Any]]
) -> dict[str, Any]:
    """Build the report from the predictions.

    Every score here comes from the shared metrics module; this function only
    arranges them. The per-category rows are the shared confusion matrix's own
    rows, so the F1 of a category in this report is the F1 of that category in
    the matrix.
    """
    matrix: ConfusionMatrix = confusionMatrix(predictions)
    per_category = [
        {
            "category": row["class"],
            "support": row["support"],
            "precision": row["precision"],
            "recall": row["recall"],
            "f1": row["f1"],
        }
        for row in matrix["perClass"]
    ]
    size = len(per_ticket)
    priority_correct = sum(1 for row in per_ticket if row["priorityCorrect"])
    route_correct = sum(1 for row in per_ticket if row["routeCorrect"])
    return {
        "size": size,
        "accuracy": accuracy(predictions),
        "perCategory": per_category,
        "macroF1": matrix["macroF1"],
        "macroPrecision": matrix["macroPrecision"],
        "macroRecall": matrix["macroRecall"],
        "matrix": matrix,
        "priorityAccuracy": 0.0 if size == 0 else priority_correct / size,
        "routeAccuracy": 0.0 if size == 0 else route_correct / size,
        "perTicket": list(per_ticket),
    }


def score_category(
    predictions: Sequence[dict[str, str]], category: str
) -> dict[str, float]:
    """The score of one category against a set of predictions.

    A thin wrapper over the shared metrics, kept here so a reader sees the
    shared module being used rather than reimplemented.
    """
    return {
        "precision": precision(predictions, category),
        "recall": recall(predictions, category),
        "f1": f1(predictions, category),
    }


def prompt_tokens(text: str) -> int:
    """The tokens a prompt costs, from the shared builder."""
    return estimateTokens(text)


def hash_parts(parts: PromptParts) -> str:
    """The content hash of a prompt's parts, from the shared builder."""
    return promptHash(parts)


__all__ = [
    "CATEGORIES",
    "PRIORITIES",
    "PROMPT_ID",
    "ROUTES",
    "TRIAGE_SCHEMA",
    "GoldLabels",
    "LabelledTicket",
    "Triage",
    "TriageError",
    "TriageResult",
    "TriageService",
    "build_report",
    "hash_parts",
    "parse_triage",
    "prompt_tokens",
    "score_category",
    "v1_parts",
    "v2_parts",
]
