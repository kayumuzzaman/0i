# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v2 = v1 + a recorded agent loop over the shared tool registry.

Write tools pause until a person of the same tenant approves, and an approval that is
sent twice returns the stored observation instead of acting twice. Nothing about a turn
lives in a shared field: two users can run turns at the same time.
"""

from __future__ import annotations

import hashlib
import json
import sys
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from shared.agents import ToolCall, ToolRegistry, ToolResult, validate_arguments

_CAPSTONE = Path(__file__).resolve().parent.parent
if str(_CAPSTONE) not in sys.path:
    sys.path.insert(0, str(_CAPSTONE))
from prev import load_version

_P: Any = load_version(1)

LoreAuthManager = _P.LoreAuthManager
LoreStreamingChat = _P.LoreStreamingChat
UserSession = _P.UserSession
ProviderRequest = _P.ProviderRequest
ProviderResponse = _P.ProviderResponse
RecordedProvider = _P.RecordedProvider
ProviderFixtureMissingError = _P.ProviderFixtureMissingError
AccessDeniedError = _P.AccessDeniedError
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
BASE_CAPABILITIES = _P.BASE_CAPABILITIES
BASE_SCOPES = _P.BASE_SCOPES
ACCESS = _P.ACCESS
provider_key = _P.provider_key
owner_key = _P.owner_key
require_scope = _P.require_scope
retriever_of = _P.retriever_of
start_server = _P.start_server

VERSION = "v2"
V2_CAPABILITIES = ["agent.tool-loop", "agent.approval", "agent.idempotency"]


@dataclass
class AgentTool:
    """`execute(session, **arguments)`.

    The session is that of the turn, so a tool can only see what this user may see.
    """

    name: str
    description: str
    parameters: dict[str, Any]
    execute: Callable[..., Any]
    requires_approval: bool = False
    required_scope: str | None = None


@dataclass
class AgentStep:
    thought: str
    tool_call: ToolCall | None = None
    result: Any = None
    final_answer: str | None = None


@dataclass(frozen=True)
class AgentPlan:
    tool: str
    arguments: dict[str, Any]
    thought: str


@dataclass
class AgentTurn:
    status: str
    steps: list[AgentStep]


def agent_plan_request(prompt: str, tenant_id: str) -> ProviderRequest:
    return ProviderRequest(
        purpose="agent-plan",
        model="lore-planner",
        tenant_id=tenant_id,
        messages=[{"role": "user", "content": prompt}],
    )


@dataclass
class ApprovalCase:
    """A write call that waits for a person's decision, or has had it."""

    call: ToolCall
    # Whose turn it was. Only this tenant may decide, and the tool runs as this user.
    session: Any
    decision: str = "waiting"
    # The key the call was approved with.
    key: str | None = None


@dataclass
class IdempotencyRecord:
    """`observation` stays None while the call runs, or if its outcome was lost."""

    payload_hash: str
    observation: str | None = None


class ApprovalError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def _hash_payload(payload: Any) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


class LoreAgentRuntime:
    def __init__(self, service: LoreService) -> None:
        self.service = service
        self.tools: dict[str, AgentTool] = {}
        self._approvals: dict[str, ApprovalCase] = {}
        self._idempotency: dict[str, IdempotencyRecord] = {}
        self._last_results: dict[str, list[str]] = {}

    def register_tool(self, tool: AgentTool) -> LoreAgentRuntime:
        self.tools[tool.name] = tool
        return self

    def _execute(self, call: ToolCall, session: Any) -> ToolResult:
        """Run one call through the shared registry, bound to the user of the turn."""
        registry = ToolRegistry()
        tool = self.tools.get(call["name"])
        if tool:
            registry.register(
                {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.parameters,
                    "execute": lambda **args: tool.execute(session, **args),  # pyright: ignore[reportUnknownLambdaType]
                }
            )
        return registry.execute(call)

    def last_results_for(self, session: Any) -> list[str]:
        """What the last approved call of this user returned; later chats may use it."""
        return self._last_results.get(owner_key(session.tenant_id, session.user_id), [])

    def plan(self, prompt: str, session: Any) -> AgentPlan:
        response = self.service.complete(
            agent_plan_request(prompt, session.tenant_id), session
        )
        parsed = json.loads("".join(response.tokens))
        if not isinstance(parsed, dict) or not isinstance(parsed.get("tool"), str):
            raise TypeError("recorded plan is not a tool call")
        return AgentPlan(
            tool=parsed["tool"],
            arguments=parsed.get("arguments") or {},
            thought=parsed.get("thought", ""),
        )

    def _prepare(self, name: str, args: dict[str, Any], session: Any) -> ToolCall:
        """Check a call against its tool and the user's scopes. Nothing runs here."""
        tool = self.tools.get(name)
        if tool is None:
            raise ValueError(f"unknown tool {name}")
        validation = validate_arguments(tool.parameters, args)
        if not validation["valid"]:
            raise ValueError("; ".join(validation["errors"]))
        if tool.required_scope:
            self.service.assert_scope(session, tool.required_scope)
        return {"id": f"call_{uuid.uuid4()}", "name": name, "arguments": args}

    def request_approval(
        self, name: str, args: dict[str, Any], session: Any
    ) -> ToolCall:
        """Queue a write call. It runs when a person of the same tenant approves it."""
        call = self._prepare(name, args, session)
        self._approvals[call["id"]] = ApprovalCase(call, session)
        return call

    def run_turn(
        self, prompt: str, session: Any, plan: AgentPlan | None = None
    ) -> AgentTurn:
        try:
            decided = plan or self.plan(prompt, session)
            thought, name, args = decided.thought, decided.tool, decided.arguments
            tool = self.tools.get(name)
            if tool and tool.requires_approval:
                call = self.request_approval(name, args, session)
                step = AgentStep(thought=thought, tool_call=call)
                return AgentTurn("paused_for_approval", [step])
            call = self._prepare(name, args, session)
            result = self._execute(call, session)
            step = AgentStep(thought=thought, tool_call=call, result=result)
            return AgentTurn("error" if result.get("isError") else "completed", [step])
        except AccessDeniedError:
            # A refusal keeps its HTTP status; any other failure ends the turn as an error.
            raise
        except Exception as error:  # noqa: BLE001
            step = AgentStep(thought=str(error), final_answer="error")
            return AgentTurn("error", [step])

    def resolve_approval(
        self,
        call_id: str,
        approved: bool,
        approver: Any,
        idempotency_key: str | None = None,
    ) -> AgentStep:
        found = self._approvals.get(call_id)
        # The same answer for an unknown call and for a call of another tenant.
        if not found or found.session.tenant_id != approver.tenant_id:
            raise ApprovalError(409, f"no pending approval matching {call_id}")
        call, session = found.call, found.session
        owner = owner_key(session.tenant_id, session.user_id)
        if not approved:
            if found.decision != "waiting":
                raise ApprovalError(409, f"the call was already {found.decision}")
            found.decision = "rejected"
            self._last_results[owner] = []
            return AgentStep(thought="Operator rejected the tool call.")

        if not idempotency_key:
            raise ApprovalError(400, "an approval needs an idempotencyKey")
        # Two tenants may choose the same key.
        key = json.dumps([session.tenant_id, idempotency_key])
        repeated = found.decision == "approved" and found.key == key
        if found.decision != "waiting" and not repeated:
            raise ApprovalError(409, f"the call was already {found.decision}")

        def approve() -> None:
            found.decision = "approved"
            found.key = key

        def act() -> ToolResult:
            # Before the tool runs, so that a second key cannot start it again.
            approve()
            return self._execute(call, session)

        result = self.execute_idempotent(key, [call["name"], call["arguments"]], act)
        approve()
        self._last_results[owner] = (
            [json.dumps(result["result"])] if result.get("result") else []
        )
        return AgentStep(thought="Operator approved the tool call.", result=result)

    def execute_idempotent(
        self, key: str, payload: Any, action: Callable[[], Any]
    ) -> Any:
        """Act once per key. A key that comes back with another payload is refused."""
        payload_hash = _hash_payload(payload)
        record = self._idempotency.get(key)
        if record:
            if record.payload_hash != payload_hash:
                raise ApprovalError(422, "key was used with a different payload")
            if record.observation is None:
                raise ApprovalError(409, "still running, or its result was lost")
            return json.loads(record.observation)
        # Claim the key before acting, so that a second request cannot act as well.
        self._idempotency[key] = IdempotencyRecord(payload_hash)
        value = action()
        self._idempotency[key] = IdempotencyRecord(payload_hash, json.dumps(value))
        return value


def agent_of(service: LoreService) -> LoreAgentRuntime:
    return service.state["agent"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V2_CAPABILITIES)
    service.scopes.extend(["agent:run", "agent:approve"])
    agent = LoreAgentRuntime(service)

    def search(session: Any, **args: Any) -> list[str]:
        return [
            r.doc_id
            for r in retriever_of(service).retrieve(
                str(args.get("query", "")), session.tenant_id, session.access_groups
            )
        ]

    agent.register_tool(
        AgentTool(
            name="search_docs",
            description="Read-only search of authorised documents",
            parameters={
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
            },
            execute=search,
        )
    )
    agent.register_tool(
        AgentTool(
            name="draft_ticket",
            description="Write a follow-up ticket (requires approval)",
            parameters={
                "type": "object",
                "properties": {"title": {"type": "string"}, "body": {"type": "string"}},
                "required": ["title", "body"],
            },
            execute=lambda _session, **args: f"ticket:{args.get('title', '')}",  # pyright: ignore[reportUnknownLambdaType]
            requires_approval=True,
        )
    )
    service.state["agent"] = agent

    base_context = service.chat_context

    def chat_context(input: ChatContextInput) -> ChatContext:
        context = base_context(input)
        # What this user's last approved tool call returned is added to the context.
        extra = agent.last_results_for(input.session)
        if extra:
            context.context = f"{context.context or ''}\n" + "\n".join(extra)
        return context

    service.chat_context = chat_context
    return service


def create_app(
    service: LoreService,
    extend: Callable[[FastAPI, LoreService], None] | None = None,
) -> FastAPI:
    def extend_routes(app: FastAPI, svc: LoreService) -> None:
        @app.post("/agent/turn")
        async def agent_turn(request: Request):
            try:
                session = require_scope(svc, "agent:run")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not isinstance(body.get("prompt"), str):
                return JSONResponse({"error": "prompt must be a string"}, 400)
            turn = agent_of(svc).run_turn(body["prompt"], session)
            return {"status": turn.status, "steps": [_step_json(s) for s in turn.steps]}

        @app.post("/agent/approve")
        async def approve(request: Request):
            try:
                session = require_scope(svc, "agent:approve")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not body.get("callId") or not isinstance(body.get("approved"), bool):
                return JSONResponse({"error": "callId and approved are required"}, 400)
            try:
                step = agent_of(svc).resolve_approval(
                    body["callId"],
                    body["approved"],
                    session,
                    body.get("idempotencyKey"),
                )
            except ApprovalError as error:
                return JSONResponse({"error": str(error)}, error.status)
            return {"step": _step_json(step)}

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


_json = _P._json
_deny = _P._deny


def _step_json(step: AgentStep) -> dict[str, Any]:
    return {
        "thought": step.thought,
        "toolCall": step.tool_call,
        "result": step.result,
        "finalAnswer": step.final_answer,
    }
