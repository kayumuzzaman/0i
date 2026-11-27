"""Project B starter: the triage service. This file is yours.

A ``TriageService`` takes a ticket, builds a prompt from a **versioned**
template, calls the provider with structured output, and returns the
classification as four **separate** fields: ``category``, ``priority``,
``route`` and ``confidence``.

The shared layer is given and must be **imported**, not copied:

- ``shared.prompts.builder`` -- ``buildPrompt``, ``estimateTokens``,
  ``promptHash``;
- ``shared.prompts.registry`` -- ``PromptRegistry``;
- ``shared.metrics.metrics`` -- ``precision``, ``recall``, ``f1``,
  ``confusionMatrix``, ``accuracy``.

``dataset.py`` and ``provider.py`` are given: the labelled tickets and the
recorded provider.

The steps:
  1. ``TriageService``: register the two prompt versions in the registry
  2. ``triage()``: build the prompt, call the provider, parse the answer into
     four separate fields
  3. ``parse_triage()``: refuse a bad answer
  4. ``evaluate()``: score the service against the labelled split with the
     shared metrics
  5. ``prompt_parts_for()``: put the ticket in the prompt -- and only the
     subject and the body, never the gold labels

Check with ``uv run project B``.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any, TypedDict

from dataset import LabelledTicket, ticket_input

from shared.metrics.metrics import (
    ConfusionMatrix,
    PredictionPair,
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


def v2_parts() -> PromptParts:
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
        # TODO step 1: register v1_parts() and v2_parts() under PROMPT_ID, so
        # the registry holds two versions of the same prompt.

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
        # TODO step 1: look the version up in the registry and build it with
        # the shared buildPrompt, with pricePerMillionTokens self.price. An
        # unknown version is a TriageError(404, ...).
        raise NotImplementedError(
            f"TODO step 1: look the prompt version {version if version is not None else 'latest'} "
            "up in the registry and build it"
        )

    def prompt_parts_for(
        self, ticket: dict[str, str], version: int | None = None
    ) -> PromptParts:
        """The prompt body for one ticket: the template with the ticket's
        subject and body in the context.

        **The gold labels never appear here.** The ticket arrives as
        ``{"subject", "body"}`` -- :func:`ticket_input` -- and nothing else
        about it is copied in.
        """
        # TODO step 5: take the version's parts and put the ticket's subject and
        # body in the context, using ticket_input(ticket) and nothing else.
        raise NotImplementedError(
            "TODO step 5: put the ticket's subject and body in the prompt context: "
            f"{ticket.get('subject')!r}, version {version if version is not None else 'latest'}"
        )

    def triage(
        self, ticket: dict[str, str], version: int | None = None
    ) -> TriageResult:
        """Triage one ticket.

        The answer comes back as four separate fields. A model that answers
        with something else -- prose, a partial object, an unknown category --
        is a bad answer, and the service says so rather than passing it on.
        """
        # TODO step 2: check the ticket, build the prompt, call the provider
        # with structuredOutput, parse the answer with parse_triage, and
        # record the result with its prompt version and hash.
        raise NotImplementedError(
            f"TODO step 2: triage {ticket.get('subject')!r} with version "
            f"{version if version is not None else 'latest'}"
        )

    def evaluate(
        self, tickets: Sequence[LabelledTicket], version: int | None = None
    ) -> dict[str, Any]:
        """Score the service against a labelled split.

        The split's gold labels are read **here**, after the predictions are
        made: they never reach a request. Every ticket is triaged with the
        given prompt version, and the predictions are scored with the shared
        metrics.

        The report carries precision, recall and F1 **per category**, plus the
        accuracy, the macro averages and the confusion matrix.
        """
        # TODO step 4: triage every ticket, build the prediction pairs, and
        # score them with the shared confusionMatrix and accuracy.
        raise NotImplementedError(
            f"TODO step 4: score {len(tickets)} tickets against the labelled split with "
            f"version {version if version is not None else 'latest'}"
        )


def parse_triage(text: str) -> Triage:
    """Parse the model's answer into four separate fields.

    A bad answer -- prose, a partial object, a category outside the list -- is
    refused with a 502, because a classification nobody can trust is worse than
    no classification.
    """
    # TODO step 3: parse the JSON, check the four fields, and refuse a bad
    # answer with a TriageError(502, ...).
    raise NotImplementedError(
        f"TODO step 3: parse the model's answer {text!r} into four fields"
    )


def build_report(
    predictions: Sequence[PredictionPair], per_ticket: Sequence[dict[str, Any]]
) -> dict[str, Any]:
    """Build the report from the predictions.

    Every score here comes from the shared metrics module; this function only
    arranges them. The per-category rows are the shared confusion matrix's own
    rows, so the F1 of a category in this report is the F1 of that category in
    the matrix.
    """
    # TODO step 4: read the scores off the shared confusionMatrix and accuracy.
    raise NotImplementedError(
        f"TODO step 4: read the scores of {len(predictions)} predictions and "
        f"{len(per_ticket)} tickets off the shared confusion matrix"
    )


def score_category(
    predictions: Sequence[PredictionPair], category: str
) -> dict[str, float]:
    """The score of one category against a set of predictions.

    A thin wrapper over the shared metrics, kept here so a reader sees the
    shared module being used rather than reimplemented.
    """
    # TODO step 4: use the shared precision, recall and f1.
    raise NotImplementedError(
        f"TODO step 4: score the category {category} over {len(predictions)} predictions "
        "with the shared metrics"
    )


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
    "BuiltPrompt",
    "ChatOptions",
    "ConfusionMatrix",
    "Message",
    "PredictionPair",
    "PromptParts",
    "Triage",
    "TriageError",
    "TriageResult",
    "TriageService",
    "accuracy",
    "buildPrompt",
    "build_report",
    "confusionMatrix",
    "estimateTokens",
    "f1",
    "hash_parts",
    "json",
    "parse_triage",
    "precision",
    "promptHash",
    "prompt_tokens",
    "recall",
    "score_category",
    "ticket_input",
    "v1_parts",
    "v2_parts",
]
