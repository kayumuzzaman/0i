# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Project H Solution: taking the chatbot to production.

Built on Project A: every model turn goes through Project A's ChatService with its
recorded transport. Tenant policy, guardrails, scoped cache, canary routing, GenAI
spans, a recorded eval gate, feedback, shadow mode and flags sit around that call.
"""

from __future__ import annotations

import hashlib
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

_A = Path(__file__).resolve().parents[2] / "a-chatbot" / "solution"
_CODE = Path(__file__).resolve().parents[3]
for _path in (str(_CODE), str(_A)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from chatbot import ChatService
from registry import PROVIDERS, RecordedConnections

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
    case_id: str
    expected: bool
    marker: str


class ProductionChatbotService:
    def __init__(self) -> None:
        self.tenant_policies: dict[str, TenantPolicy] = {}
        self.tenant_usage: dict[str, int] = {}
        self.response_cache: dict[str, str] = {}
        self.traces: list[TraceSpan] = []
        self.connections = RecordedConnections()
        self.upstream = ChatService(connections=self.connections)
        self.eval_cases: list[EvalCase] = []
        self.feedback: list[dict[str, Any]] = []
        self.shadow_comparisons: list[dict[str, Any]] = []
        self.flags: dict[str, bool] = {}
        self.canary_model: str | None = None
        self.canary_split_percentage = 0
        self.canary_error_count = 0
        self.canary_total_requests = 0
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
        return list(self.connections.log)

    def clear_cache(self) -> None:
        self.response_cache.clear()

    def configure_canary(self, canary_model: str, split_percentage: int) -> None:
        self.canary_model = canary_model
        self.canary_split_percentage = split_percentage
        self.canary_error_count = 0
        self.canary_total_requests = 0
        self.circuit_breaker_tripped = False

    def record_canary_outcome(self, success: bool) -> None:
        self.canary_total_requests += 1
        if not success:
            self.canary_error_count += 1
            if (
                self.canary_total_requests >= 3
                and self.canary_error_count / self.canary_total_requests > 0.3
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

    def run_eval_gate(self, min_pass_rate: float) -> dict[str, Any]:
        if not self.eval_cases:
            return {
                "passed": False,
                "passRate": 0,
                "cases": 0,
                "minPassRate": min_pass_rate,
            }
        pairs = [
            {
                "predicted": "pass" if case.marker else "fail",
                "actual": "pass" if case.expected else "fail",
            }
            for case in self.eval_cases
        ]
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
            r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,})\b",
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

    def _semconv(
        self, model: str, prompt_tokens: int, completion_tokens: int
    ) -> dict[str, Any]:
        return {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": self.upstream.providers()["provider"],
            "gen_ai.request.model": model,
            "gen_ai.response.model": model,
            "gen_ai.usage.input_tokens": prompt_tokens,
            "gen_ai.usage.output_tokens": completion_tokens,
        }

    def _block(
        self, trace_id: str, span_id: str, tenant: str, model: str, message: str
    ) -> None:
        self.traces.append(
            TraceSpan(
                trace_id,
                span_id,
                None,
                int(time.time() * 1000),
                tenant,
                model,
                0,
                0,
                0.0,
                "BLOCKED",
                False,
                self._semconv(model, 0, 0),
            )
        )
        raise ValueError(message)

    def _call_upstream(self, message: str, provider: str, model: str) -> dict[str, Any]:
        entry = next((e for e in PROVIDERS if e.id == provider), None)
        if entry is None:
            raise ValueError(f"no such provider: {provider}")
        self.upstream.select(
            {
                "provider": entry.id,
                "model": model if model in entry.models else entry.models[0],
            }
        )
        events = list(self.upstream.chat(message))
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

    def chat(self, req: ChatRequest) -> ChatResponse:
        self.sequence += 1
        trace_id = f"tr_{self.sequence}"
        span_id = f"sp_{self.sequence}"
        started = time.time()
        started_ms = int(started * 1000)
        policy = self.tenant_policies.get(req.tenant_id)
        if not policy:
            self._block(
                trace_id,
                span_id,
                req.tenant_id,
                req.model,
                f"Unauthorized tenant: '{req.tenant_id}' has no configured policy.",
            )
        if policy is None:
            raise ValueError(
                f"Unauthorized tenant: '{req.tenant_id}' has no configured policy."
            )
        active = policy
        if req.provider not in active.allowed_providers:
            self._block(
                trace_id,
                span_id,
                req.tenant_id,
                req.model,
                f"Provider '{req.provider}' violates tenant '{req.tenant_id}' data locality policy. "
                f"Allowed: {', '.join(active.allowed_providers)}",
            )
        if not active.allow_retention and req.provider_retains_data:
            self._block(
                trace_id,
                span_id,
                req.tenant_id,
                req.model,
                f"Provider '{req.provider}' retains data, which tenant '{req.tenant_id}' policy forbids.",
            )
        used = self.tenant_usage.get(req.tenant_id, 0)
        estimated = max(10, len(req.user_message) // 4)
        if used + estimated > active.monthly_token_quota:
            self._block(
                trace_id,
                span_id,
                req.tenant_id,
                req.model,
                f"Monthly token quota exceeded for tenant '{req.tenant_id}' "
                f"({used}/{active.monthly_token_quota}).",
            )
        if self._check_prompt_injection(req.user_message):
            self._block(
                trace_id,
                span_id,
                req.tenant_id,
                req.model,
                "Security violation: Prompt injection attempt detected.",
            )

        sanitized = self._redact_pii(req.user_message)
        cache_key = f"{req.tenant_id}:{sanitized}"
        if cache_key in self.response_cache:
            cached = self.response_cache[cache_key]
            self.traces.append(
                TraceSpan(
                    trace_id,
                    span_id,
                    None,
                    started_ms,
                    req.tenant_id,
                    req.model,
                    0,
                    0,
                    (time.time() - started) * 1000,
                    "OK",
                    True,
                    self._semconv(req.model, 0, 0),
                )
            )
            return ChatResponse(cached, True, req.model, 0, 0, trace_id)

        explicit_human = bool(
            re.search(
                r"\b(human|operator|representative|agent|talk to someone)\b",
                req.user_message,
                re.IGNORECASE,
            )
        )
        confidence = (
            req.simulated_confidence if req.simulated_confidence is not None else 0.92
        )
        if explicit_human or confidence < 0.7:
            reason = "EXPLICIT_USER_REQUEST" if explicit_human else "LOW_CONFIDENCE"
            self.traces.append(
                TraceSpan(
                    trace_id,
                    span_id,
                    None,
                    started_ms,
                    req.tenant_id,
                    req.model,
                    50,
                    15,
                    (time.time() - started) * 1000,
                    "OK",
                    False,
                    self._semconv(req.model, 50, 15),
                )
            )
            return ChatResponse(
                "Your inquiry has been escalated to an on-call human operator.",
                False,
                req.model,
                50,
                15,
                trace_id,
                True,
                reason,
            )

        selected_model = req.model
        if (
            self.canary_model
            and not self.circuit_breaker_tripped
            and self.canary_split_percentage > 0
        ):
            hash_value = 2166136261
            for char in f"{req.tenant_id}:{req.user_id or 'anon'}:{sanitized}":
                hash_value ^= ord(char)
                hash_value = (hash_value * 16777619) & 0xFFFFFFFF
            if hash_value % 100 < self.canary_split_percentage:
                selected_model = self.canary_model

        completion = self._call_upstream(sanitized, req.provider, selected_model)
        if self.shadow and self.shadow.get("enabled") and self.flag("shadow"):
            shadow = self._call_upstream(
                sanitized, req.provider, str(self.shadow.get("model"))
            )
            self.shadow_comparisons.append(
                {
                    "traceId": trace_id,
                    "primaryTokens": completion["outputTokens"],
                    "shadowTokens": shadow["outputTokens"],
                    "sameText": shadow["text"] == completion["text"],
                }
            )
        self.tenant_usage[req.tenant_id] = (
            used + completion["inputTokens"] + completion["outputTokens"]
        )
        self.response_cache[cache_key] = completion["text"]
        self.traces.append(
            TraceSpan(
                trace_id,
                span_id,
                None,
                started_ms,
                req.tenant_id,
                completion["model"],
                completion["inputTokens"],
                completion["outputTokens"],
                (time.time() - started) * 1000,
                "OK",
                False,
                self._semconv(
                    completion["model"],
                    completion["inputTokens"],
                    completion["outputTokens"],
                ),
            )
        )
        return ChatResponse(
            completion["text"],
            False,
            completion["model"],
            completion["inputTokens"],
            completion["outputTokens"],
            trace_id,
        )
