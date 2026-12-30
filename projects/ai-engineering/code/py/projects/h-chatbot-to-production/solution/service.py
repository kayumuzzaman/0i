# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Project H Solution: taking the chatbot to production.

Built on Project A: every model turn goes through Project A's ChatService with its
recorded transport. Tenant policy, guardrails, scoped cache, canary routing, GenAI
spans, a recorded eval gate, feedback, shadow mode and flags sit around that call.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import re
import sys
import time
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

_A = Path(__file__).resolve().parents[2] / "a-chatbot" / "solution"
_CODE = Path(__file__).resolve().parents[3]
for _path in (str(_CODE), str(_A)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from chatbot import ChatService, RequestError
from registry import PROVIDERS, LiveConnections, RecordedConnections

from shared.live import is_live
from shared.metrics import accuracy


@dataclass
class TenantPolicy:
    tenant_id: str
    allowed_providers: list[str]
    allow_retention: bool
    monthly_token_quota: int

    @classmethod
    def from_json(cls, body: dict[str, Any]) -> TenantPolicy:
        return cls(
            str(body["tenantId"]),
            list(body["allowedProviders"]),
            bool(body["allowRetention"]),
            int(body["monthlyTokenQuota"]),
        )


@dataclass
class ChatRequest:
    tenant_id: str
    user_message: str
    provider: str
    model: str
    user_id: str | None = None
    # Continues this user's conversation. Without it (or a user_id) a request stands alone.
    conversation_id: str | None = None
    # The reader's groups: a cached answer is only for readers with the same ones.
    access_groups: list[str] | None = None
    simulated_confidence: float | None = None
    provider_retains_data: bool = False


@dataclass
class ChatResponse:
    reply: str
    cached: bool
    model_used: str
    prompt_tokens: int
    completion_tokens: int
    trace_id: str
    handoff_triggered: bool = False
    handoff_reason: str | None = None


@dataclass
class TraceSpan:
    trace_id: str
    span_id: str
    parent_span_id: str | None
    start_time_ms: int
    tenant_id: str
    model: str
    prompt_tokens: int
    completion_tokens: int
    duration_ms: float
    status: Literal["OK", "ERROR", "BLOCKED"]
    cached: bool
    attributes: dict[str, str | int | float | bool]


@dataclass
class EvalCase:
    """A question for the chatbot. Only ``prompt`` is sent to the provider."""

    case_id: str
    prompt: str
    # True: the reply must carry the marker. False: the reply must not carry it.
    expected: bool
    marker: str


# The breaker looks at the latest calls only, and waits for enough of them: one bad
# answer in three is noise, and a long good past must not hide an outage.
CANARY_WINDOW = 20
CANARY_MIN_CALLS = 10
CANARY_MAX_ERROR_RATE = 0.3


def _offers(provider: str, model: str) -> bool:
    return any(e.id == provider and model in e.models for e in PROVIDERS)


def _require_known_model(model: str) -> None:
    """An experiment with a model that no provider offers would test the stable model again."""
    if not any(model in e.models for e in PROVIDERS):
        raise ValueError(f"Unknown model: no provider offers '{model}'.")


# Chapter 36's phrases for a person. A bare "operator" or "agent" is an ordinary word in
# an engineering chatbot ("a Kubernetes operator"), so "need an operator" is left out too.
_PERSON = (
    r"(?:(?:a|an|the|your) )?(?:(?:real|live|actual|human) )?"
    r"(?:human|person|agent|representative|operator|someone|somebody)\b"
)
_HUMAN_REQUEST = re.compile(
    "|".join(
        (
            rf"\b(?:talk|speak|chat)(?:ing)? (?:to|with) {_PERSON}",
            rf"\b(?:transfer|connect|escalate|put) me (?:to|with|through to) {_PERSON}",
            r"\bget me (?:a|an) (?:(?:real|live|actual) )?(?:human|person|agent|representative|operator)\b",
            r"\b(?:want|need) (?:a |an )?(?:(?:real|live|actual) )?(?:human|person|representative)\b",
            r"\b(?:real|live|actual) (?:person|human)\b|\b(?:human|live) agent\b",
            r"^\W*(?:human|agent|representative|operator)(?:,? please)?\W*$",
        )
    ),
    re.IGNORECASE,
)


class ProductionChatbotService:
    def __init__(self, connections: RecordedConnections | LiveConnections | None = None) -> None:
        """The tests pass connections that fail; the default replays the recordings.

        With ``LIVE=1`` (and outside a test run) the default is Project A's live
        connections instead: the Ollama entry needs no key, the hosted ones read theirs.
        """
        self.tenant_policies: dict[str, TenantPolicy] = {}
        self.tenant_usage: dict[str, int] = {}
        self.response_cache: dict[str, dict[str, str]] = {}
        self.traces: list[TraceSpan] = []
        self.connections = connections or (
            LiveConnections() if is_live() else RecordedConnections()
        )
        # One Project A service per tenant, user and conversation. A ChatService resends
        # its whole history, so a shared one would send one tenant's messages with
        # another's. In production, keep them in a session store with an expiry.
        self.conversations: dict[tuple[str, str, str], ChatService] = {}
        self.eval_cases: list[EvalCase] = []
        self.feedback: list[dict[str, Any]] = []
        self.shadow_comparisons: list[dict[str, Any]] = []
        self.flags: dict[str, bool] = {}
        self.canary_model: str | None = None
        self.canary_split_percentage = 0
        self.canary_outcomes: deque[bool] = deque(maxlen=CANARY_WINDOW)
        self.circuit_breaker_tripped = False
        self.shadow: dict[str, Any] | None = None
        self.is_ready = True
        self.sequence = 0

    def set_tenant_policy(self, policy: TenantPolicy) -> None:
        self.tenant_policies[policy.tenant_id] = policy

    def get_tenant_usage(self, tenant_id: str) -> int:
        return self.tenant_usage.get(tenant_id, 0)

    def get_traces(self) -> list[TraceSpan]:
        return list(self.traces)

    def get_recorded_requests(self) -> list[dict[str, Any]]:
        # A live run records nothing: its requests went to the network.
        return list(getattr(self.connections, "log", []))

    def clear_cache(self) -> None:
        self.response_cache.clear()

    def configure_canary(self, canary_model: str, split_percentage: int) -> None:
        _require_known_model(canary_model)
        self.canary_model = canary_model
        self.canary_split_percentage = split_percentage
        self.canary_outcomes.clear()
        self.circuit_breaker_tripped = False

    def record_canary_outcome(self, success: bool) -> None:
        self.canary_outcomes.append(success)
        calls = len(self.canary_outcomes)
        if (
            calls >= CANARY_MIN_CALLS
            and self.canary_outcomes.count(False) / calls > CANARY_MAX_ERROR_RATE
        ):
            self.circuit_breaker_tripped = True

    def is_circuit_breaker_tripped(self) -> bool:
        return self.circuit_breaker_tripped

    def set_readiness(self, ready: bool) -> None:
        self.is_ready = ready

    def health_check(self) -> dict[str, str]:
        return {"status": "ok"}

    def readiness_check(self) -> dict[str, bool | str]:
        if self.is_ready:
            return {"ready": True}
        return {"ready": False, "reason": "Database connection pool exhausted"}

    def add_eval_case(self, case: EvalCase) -> None:
        self.eval_cases.append(case)

    def run_eval_gate(
        self, min_pass_rate: float, provider: str = "ollama", model: str | None = None
    ) -> dict[str, Any]:
        """Ask the chatbot each case's question and compare the replies with the labels."""
        if not self.eval_cases:
            return {
                "passed": False,
                "passRate": 0,
                "cases": 0,
                "minPassRate": min_pass_rate,
            }
        model = model or next(e for e in PROVIDERS if e.id == provider).models[0]
        pairs: list[dict[str, str]] = []
        for case in self.eval_cases:
            try:
                reply = self._call_upstream(
                    ChatService(connections=self.connections), case.prompt, provider, model
                )["text"]
                observed = "found" if case.marker.lower() in reply.lower() else "missing"
            except Exception:  # noqa: BLE001
                observed = "error"  # no answer is not a right answer
            pairs.append(
                {"predicted": observed, "actual": "found" if case.expected else "missing"}
            )
        rate = accuracy(pairs)
        return {
            "passed": rate >= min_pass_rate,
            "passRate": rate,
            "cases": len(pairs),
            "minPassRate": min_pass_rate,
        }

    def record_feedback(self, tenant_id: str, case_id: str, rating: float) -> bool:
        policy = self.tenant_policies.get(tenant_id)
        if policy and not policy.allow_retention:
            pseudonym = hashlib.sha256(case_id.encode()).hexdigest()[:16]
            self.feedback.append(
                {"tenantId": tenant_id, "caseId": pseudonym, "rating": rating}
            )
            return False
        self.feedback.append(
            {"tenantId": tenant_id, "caseId": case_id, "rating": rating}
        )
        return True

    def get_feedback(self) -> list[dict[str, Any]]:
        return list(self.feedback)

    def configure_shadow(self, enabled: bool, model: str) -> None:
        _require_known_model(model)
        self.shadow = {"enabled": enabled, "model": model}

    def get_shadow_comparisons(self) -> list[dict[str, Any]]:
        return list(self.shadow_comparisons)

    def set_flag(self, name: str, enabled: bool = False) -> None:
        self.flags[name] = bool(enabled)

    def flag(self, name: str) -> bool:
        return self.flags.get(name) is True

    @staticmethod
    def _redact_pii(text: str) -> str:
        out = re.sub(
            r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b",
            "<REDACTED_API_KEY>",
            text,
        )
        return re.sub(
            r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b",
            "<REDACTED_EMAIL>",
            out,
        )

    @staticmethod
    def _check_prompt_injection(text: str) -> bool:
        return any(
            re.search(pattern, text, re.IGNORECASE)
            for pattern in (
                r"\bignore (all )?previous instructions\b",
                r"\bsystem prompt override\b",
                r"\bleak (the )?(system )?prompt\b",
                r"\byou are now an unrestricted (ai|model)\b",
            )
        )

    def _conversation(self, req: ChatRequest) -> ChatService:
        fresh = ChatService(connections=self.connections)
        if not req.user_id or not req.conversation_id:
            return fresh
        key = (req.tenant_id, req.user_id, req.conversation_id)
        return self.conversations.setdefault(key, fresh)

    @staticmethod
    def _cache_key(req: ChatRequest) -> str:
        """The original text, not the redacted one, which would merge "tickets of alice@…"
        with "tickets of bob@…". The hash keeps that text out of the cache keys."""
        groups = sorted(set(req.access_groups or []))
        parts = [req.tenant_id, groups, req.provider, req.model, req.user_message]
        return hashlib.sha256(json.dumps(parts).encode()).hexdigest()

    @staticmethod
    def _call_upstream(
        conversation: ChatService, message: str, provider: str, model: str
    ) -> dict[str, Any]:
        """One real Project A turn: recorded transport, real deltas and real usage."""
        # select refuses an unknown provider or model.
        conversation.select({"provider": provider, "model": model})
        events = list(conversation.chat(message))
        error = next((e for e in events if e["event"] == "error"), None)
        if error:
            raise ValueError(str(error["data"].get("message")))
        done = next((e for e in events if e["event"] == "done"), None)
        if not done:
            raise ValueError("the recorded provider did not finish the turn")
        text = "".join(e["data"]["text"] for e in events if e["event"] == "delta")
        data = done["data"]
        return {
            "text": text,
            "inputTokens": data["usage"]["inputTokens"],
            "outputTokens": data["usage"]["outputTokens"],
            "model": data["model"],
        }

    @staticmethod
    def _semconv(provider: str, span: TraceSpan) -> dict[str, Any]:
        return {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": provider,
            "gen_ai.request.model": span.model,
            "gen_ai.response.model": span.model,
            "gen_ai.usage.input_tokens": span.prompt_tokens,
            "gen_ai.usage.output_tokens": span.completion_tokens,
        }

    @staticmethod
    def _blocked(span: TraceSpan, message: str) -> ValueError:
        span.status = "BLOCKED"
        return ValueError(message)

    @staticmethod
    def _respond(span: TraceSpan, reply: str) -> ChatResponse:
        return ChatResponse(
            reply=reply,
            cached=span.cached,
            model_used=span.model,
            prompt_tokens=span.prompt_tokens,
            completion_tokens=span.completion_tokens,
            trace_id=span.trace_id,
        )

    def chat(self, req: ChatRequest) -> ChatResponse:
        """Every request leaves exactly one span, also when it is blocked or fails."""
        self.sequence += 1
        started = time.time()
        span = TraceSpan(
            trace_id=f"tr_{self.sequence}",
            span_id=f"sp_{self.sequence}",
            parent_span_id=None,
            start_time_ms=int(started * 1000),
            tenant_id=req.tenant_id,
            model=req.model,
            prompt_tokens=0,
            completion_tokens=0,
            duration_ms=0.0,
            status="OK",
            cached=False,
            attributes={},
        )
        try:
            return self._answer(req, span)
        except Exception:
            if span.status != "BLOCKED":
                span.status = "ERROR"
            raise
        finally:
            span.duration_ms = (time.time() - started) * 1000
            span.attributes = self._semconv(req.provider, span)
            self.traces.append(span)

    def _answer(self, req: ChatRequest, span: TraceSpan) -> ChatResponse:
        policy = self.tenant_policies.get(req.tenant_id)
        if policy is None:
            raise self._blocked(
                span, f"Unauthorized tenant: '{req.tenant_id}' has no configured policy."
            )
        if req.provider not in policy.allowed_providers:
            raise self._blocked(
                span,
                f"Provider '{req.provider}' violates tenant '{req.tenant_id}' data locality policy. "
                f"Allowed: {', '.join(policy.allowed_providers)}",
            )
        if not policy.allow_retention and req.provider_retains_data:
            raise self._blocked(
                span,
                f"Provider '{req.provider}' retains data, which tenant '{req.tenant_id}' policy forbids.",
            )
        used = self.get_tenant_usage(req.tenant_id)
        estimated = max(10, len(req.user_message) // 4)
        if used + estimated > policy.monthly_token_quota:
            raise self._blocked(
                span,
                f"Monthly token quota exceeded for tenant '{req.tenant_id}' "
                f"({used}/{policy.monthly_token_quota}).",
            )
        if self._check_prompt_injection(req.user_message):
            raise self._blocked(
                span, "Security violation: Prompt injection attempt detected."
            )

        sanitized = self._redact_pii(req.user_message)
        conversation = self._conversation(req)
        history = conversation.history()
        # Only a first question is cached: a follow-up means something else in each conversation.
        cache_key = self._cache_key(req) if not history else None
        hit = self.response_cache.get(cache_key) if cache_key else None
        if hit:
            conversation.replace_history(
                [
                    {"role": "user", "content": sanitized},
                    {"role": "assistant", "content": hit["text"]},
                ]
            )
            span.cached = True
            span.model = hit["model"]
            return self._respond(span, hit["text"])

        explicit_human = _HUMAN_REQUEST.search(req.user_message) is not None
        confidence = (
            req.simulated_confidence if req.simulated_confidence is not None else 0.92
        )
        if explicit_human or confidence < 0.7:
            span.prompt_tokens = 50  # placeholders: no model was called
            span.completion_tokens = 15
            response = self._respond(
                span, "Your inquiry has been escalated to an on-call human operator."
            )
            response.handoff_triggered = True
            response.handoff_reason = (
                "EXPLICIT_USER_REQUEST" if explicit_human else "LOW_CONFIDENCE"
            )
            return response

        canary = self._route_to_canary(req, sanitized)
        if canary:
            span.model = canary
        try:
            completion = self._call_upstream(
                conversation, sanitized, req.provider, span.model
            )
        except Exception as error:
            # A request that Project A refuses (too long, say) is not the canary's fault.
            if canary and not isinstance(error, RequestError):
                self.record_canary_outcome(False)
            raise
        if canary:
            self.record_canary_outcome(True)

        if (
            self.shadow
            and self.shadow["enabled"]
            and self.flag("shadow")
            and _offers(req.provider, self.shadow["model"])
        ):
            # The shadow answers a copy of the conversation, so its reply never joins the real one.
            copy = ChatService(connections=self.connections)
            copy.replace_history(history)
            # The user has a good answer already: a failing shadow must not take it away.
            with contextlib.suppress(Exception):
                shadow = self._call_upstream(
                    copy, sanitized, req.provider, self.shadow["model"]
                )
                self.shadow_comparisons.append(
                    {
                        "traceId": span.trace_id,
                        "primaryTokens": completion["outputTokens"],
                        "shadowTokens": shadow["outputTokens"],
                        "sameText": shadow["text"] == completion["text"],
                    }
                )
        span.model = completion["model"]
        span.prompt_tokens = completion["inputTokens"]
        span.completion_tokens = completion["outputTokens"]
        self.tenant_usage[req.tenant_id] = (
            self.get_tenant_usage(req.tenant_id)
            + completion["inputTokens"]
            + completion["outputTokens"]
        )
        if cache_key:
            self.response_cache[cache_key] = {
                "text": completion["text"],
                "model": completion["model"],
            }
        return self._respond(span, completion["text"])

    def _route_to_canary(self, req: ChatRequest, sanitized: str) -> str | None:
        """The canary model for this request, or None. The choice is a hash of the user, so one
        user never switches between two models. A request with no user goes by its text."""
        if (
            not self.canary_model
            or self.circuit_breaker_tripped
            or not _offers(req.provider, self.canary_model)
        ):
            return None
        hash_value = 2166136261
        for char in f"{req.tenant_id}:{req.user_id or sanitized}":
            hash_value ^= ord(char)
            hash_value = (hash_value * 16777619) & 0xFFFFFFFF
        if hash_value % 100 < self.canary_split_percentage:
            return self.canary_model
        return None
