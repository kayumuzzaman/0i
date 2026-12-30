# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v4 = v3 + the shared OS-process sandbox and recorded ambient seams."""

from __future__ import annotations

import base64
import hashlib
import json
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from shared.retrieval import ScoredId, apply_access_filter
from shared.sandbox import (
    DENIED_EXIT_CODE,
    TIMEOUT_EXIT_CODE,
    SandboxOptions,
    create_sandbox,
)

_CAPSTONE = Path(__file__).resolve().parent.parent
if str(_CAPSTONE) not in sys.path:
    sys.path.insert(0, str(_CAPSTONE))
from prev import load_version

_P: Any = load_version(3)

LoreAuthManager = _P.LoreAuthManager
LoreStreamingChat = _P.LoreStreamingChat
UserSession = _P.UserSession
ProviderRequest = _P.ProviderRequest
ProviderResponse = _P.ProviderResponse
RecordedProvider = _P.RecordedProvider
ProviderFixtureMissingError = _P.ProviderFixtureMissingError
AccessDeniedError = _P.AccessDeniedError
HeldBackError = _P.HeldBackError
JSONResponseError = _P.JSONResponseError
ChatContextInput = _P.ChatContextInput
ChatContext = _P.ChatContext
PreparedAnswer = _P.PreparedAnswer
LoreService = _P.LoreService
LoreKnowledgeRetriever = _P.LoreKnowledgeRetriever
KnowledgeDocument = _P.KnowledgeDocument
RetrievalResult = _P.RetrievalResult
GroundedCitation = _P.GroundedCitation
GroundedAnswer = _P.GroundedAnswer
AgentTool = _P.AgentTool
AgentStep = _P.AgentStep
AgentPlan = _P.AgentPlan
AgentTurn = _P.AgentTurn
ApprovalError = _P.ApprovalError
LoreAgentRuntime = _P.LoreAgentRuntime
BASE_CAPABILITIES = _P.BASE_CAPABILITIES
BASE_SCOPES = _P.BASE_SCOPES
ACCESS = _P.ACCESS
provider_key = _P.provider_key
owner_key = _P.owner_key
require_scope = _P.require_scope
retriever_of = _P.retriever_of
start_server = _P.start_server
agent_plan_request = _P.agent_plan_request
agent_of = _P.agent_of
McpOAuthService = _P.McpOAuthService
McpTokenRecord = _P.McpTokenRecord
McpClientRecord = _P.McpClientRecord
LoreMcpServer = _P.LoreMcpServer
oauth_of = _P.oauth_of
mcp_of = _P.mcp_of
MCP_PROTOCOL_VERSION = _P.MCP_PROTOCOL_VERSION

VERSION = "v4"
V4_CAPABILITIES = [
    "sandbox.process-boundary",
    "media.recorded-seams",
    "ambient.idempotent-digest",
]


@dataclass
class SandboxExecutionResult:
    success: bool
    stdout: str
    stderr: str
    exit_code: int
    error: str | None
    execution_time_ms: int
    enforcement: str


class LoreSandboxExecutor:
    """Policy wrapper: the shared sandbox is the boundary, not this class.

    Every run gets a sandbox of its own, closed when the run ends. One sandbox for the
    whole service would keep one user's files for the next user of any tenant.
    """

    def __init__(self, timeout_ms: int = 1000) -> None:
        self.options = SandboxOptions(
            timeout_ms=timeout_ms,
            allowed_commands=[
                "echo",
                "cat",
                "printf",
                "node",
                "python3",
                "true",
                "false",
            ],
        )

    def execute(self, argv: list[str], input: str = "") -> SandboxExecutionResult:
        sandbox = create_sandbox(self.options)
        try:
            result = sandbox.run(argv, input)
        finally:
            sandbox.close()
        error = None
        if result.exit_code == DENIED_EXIT_CODE:
            error = "Command denied by the process sandbox"
        elif result.exit_code == TIMEOUT_EXIT_CODE:
            error = "Command exceeded its wall-clock deadline"
        return SandboxExecutionResult(
            success=result.exit_code == 0,
            stdout=result.stdout,
            stderr=result.stderr,
            exit_code=result.exit_code,
            error=error,
            execution_time_ms=result.duration_ms,
            enforcement=sandbox.enforcement,
        )


@dataclass
class AudioTranscriptResult:
    text: str
    duration_seconds: int
    confidence: float


@dataclass
class VisionDescriptionResult:
    description: str
    tags: list[str]


@dataclass(frozen=True)
class AmbientEvent:
    source: str
    summary: str
    timestamp: int
    required_group: str | None = None


@dataclass(frozen=True)
class AmbientDigestResult:
    digest_id: str
    tenant_id: str
    summary: str
    sources_count: int
    status: str = "DRAFT_READY"


class LoreMultimodalProcessor:
    def __init__(self, service: LoreService) -> None:
        self.service = service

    def transcribe_audio(
        self, tenant_id: str, audio_base64: str, language: str = "en"
    ) -> AudioTranscriptResult:
        size = len(base64.b64decode(audio_base64))
        if size == 0:
            raise ValueError("Empty audio buffer")
        response = self.service.complete(
            ProviderRequest(
                purpose="transcription",
                model="recorded-stt",
                tenant_id=tenant_id,
                messages=[{"role": "user", "content": f"{language}:{size}"}],
            )
        )
        return AudioTranscriptResult(
            text="".join(response.tokens),
            duration_seconds=max(1, round(size / 16000)),
            confidence=float(response.metadata.get("confidence", 0)),
        )

    def describe_image(
        self, tenant_id: str, image_base64: str, prompt: str
    ) -> VisionDescriptionResult:
        size = len(base64.b64decode(image_base64))
        if size == 0:
            raise ValueError("Empty image buffer")
        response = self.service.complete(
            ProviderRequest(
                purpose="vision",
                model="recorded-vlm",
                tenant_id=tenant_id,
                messages=[{"role": "user", "content": f"{prompt}:{size}"}],
            )
        )
        return VisionDescriptionResult(
            description="".join(response.tokens),
            tags=list(response.metadata.get("tags", [])),
        )


class LoreAmbientService:
    def __init__(self, service: LoreService) -> None:
        self.service = service
        self.digests: dict[str, AmbientDigestResult] = {}

    def run_ambient_digest(
        self,
        tenant_id: str,
        events: list[AmbientEvent],
        idempotency_key: str,
        user_groups: list[str],
    ) -> AmbientDigestResult:
        # Every tenant may use the same key for the same hour, and users with other groups
        # see other events: a stored digest belongs to the tenant, the groups and the key.
        lookup = json.dumps(
            [tenant_id, sorted(set(user_groups)), idempotency_key],
            separators=(",", ":"),
            ensure_ascii=False,
        )
        if lookup in self.digests:
            return self.digests[lookup]
        candidates: list[ScoredId] = [
            ScoredId(
                id=str(i),
                score=1,
                tenantId=tenant_id,
                accessGroups=[e.required_group] if e.required_group else ["tenant"],
            )
            for i, e in enumerate(events)
        ]
        permitted = apply_access_filter(
            candidates, [*user_groups, "tenant"], {"tenantId": tenant_id}
        )
        visible = [events[int(c["id"])] for c in permitted]
        response = self.service.complete(
            ProviderRequest(
                purpose="ambient-digest",
                model="recorded-summariser",
                tenant_id=tenant_id,
                messages=[
                    {
                        "role": "user",
                        "content": "\n".join(
                            f"[{e.source}] {e.summary}" for e in visible
                        ),
                    }
                ],
            )
        )
        digest = AmbientDigestResult(
            digest_id=f"digest_{tenant_id}_{hashlib.sha256(lookup.encode()).hexdigest()[:12]}",
            tenant_id=tenant_id,
            summary="".join(response.tokens),
            sources_count=len(visible),
        )
        self.digests[lookup] = digest
        return digest


def sandbox_of(service: LoreService) -> LoreSandboxExecutor:
    return service.state["sandbox"]


def media_of(service: LoreService) -> LoreMultimodalProcessor:
    return service.state["media"]


def ambient_of(service: LoreService) -> LoreAmbientService:
    return service.state["ambient"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V4_CAPABILITIES)
    service.scopes.extend(["sandbox:run", "media:read", "ambient:run"])
    service.state["sandbox"] = LoreSandboxExecutor()
    service.state["media"] = LoreMultimodalProcessor(service)
    service.state["ambient"] = LoreAmbientService(service)
    return service


def create_app(
    service: LoreService,
    extend: Callable[[FastAPI, LoreService], None] | None = None,
) -> FastAPI:
    def extend_routes(app: FastAPI, svc: LoreService) -> None:
        @app.post("/sandbox/run")
        async def sandbox_run(request: Request):
            try:
                session = require_scope(svc, "sandbox:run")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            argv = body.get("argv")
            if not isinstance(argv, list) or not argv:
                return JSONResponse({"error": "argv must be a non-empty array"}, 400)
            tenant = body.get("tenantId")
            if tenant and tenant != session.tenant_id:
                return JSONResponse({"error": ACCESS["denied"]}, 403)
            result = sandbox_of(svc).execute(
                [str(a) for a in argv], body.get("input", "")
            )
            svc.stream.emit(
                session,
                "sandbox",
                {"exitCode": result.exit_code, "enforcement": result.enforcement},
            )
            return JSONResponse(
                {
                    "success": result.success,
                    "stdout": result.stdout,
                    "stderr": result.stderr,
                    "exitCode": result.exit_code,
                    "error": result.error,
                    "executionTimeMs": result.execution_time_ms,
                    "enforcement": result.enforcement,
                },
                200 if result.success else 400,
            )

        @app.post("/media/transcribe")
        async def transcribe(request: Request):
            try:
                session = require_scope(svc, "media:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not body.get("audioBase64"):
                return JSONResponse({"error": "audioBase64 is required"}, 400)
            try:
                transcript = media_of(svc).transcribe_audio(
                    session.tenant_id, body["audioBase64"], body.get("language", "en")
                )
                return {
                    "text": transcript.text,
                    "durationSeconds": transcript.duration_seconds,
                    "confidence": transcript.confidence,
                }
            except (AccessDeniedError, HeldBackError):
                raise
            except ValueError:  # not base64, or empty
                return JSONResponse({"error": "audioBase64 is required"}, 400)
            except Exception:  # noqa: BLE001
                return JSONResponse({"error": "upstream provider unavailable"}, 502)

        @app.post("/ambient/digest")
        async def digest(request: Request):
            try:
                session = require_scope(svc, "ambient:run")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            key = request.headers.get("X-Idempotency-Key")
            body = await _json(request)
            if not key or not isinstance(body.get("events"), list):
                return JSONResponse(
                    {"error": "X-Idempotency-Key and events are required"}, 400
                )
            tenant = body.get("tenantId") or session.tenant_id
            try:
                svc.assert_tenant(session, tenant)
            except AccessDeniedError as error:
                return _deny(error)
            events = [
                AmbientEvent(
                    source=e.get("source", "system"),
                    summary=e.get("summary", ""),
                    timestamp=e.get("timestamp", 0),
                    required_group=e.get("requiredGroup"),
                )
                for e in body["events"]
            ]
            try:
                digest = ambient_of(svc).run_ambient_digest(
                    tenant, events, key, session.access_groups
                )
            except (AccessDeniedError, HeldBackError):
                raise
            except Exception:  # noqa: BLE001
                return JSONResponse({"error": "upstream provider unavailable"}, 502)
            return {
                "digestId": digest.digest_id,
                "tenantId": digest.tenant_id,
                "summary": digest.summary,
                "sourcesCount": digest.sources_count,
                "status": digest.status,
            }

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


_deny = _P._deny
_json = _P._json
