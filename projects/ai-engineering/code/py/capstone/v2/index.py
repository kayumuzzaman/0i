# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v2 = v1 + a recorded agent loop over the shared tool registry."""

from __future__ import annotations

import json
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from shared.agents import ToolCall, ToolDefinition, ToolRegistry, validate_arguments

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
require_scope = _P.require_scope
retriever_of = _P.retriever_of
start_server = _P.start_server

VERSION = "v2"
V2_CAPABILITIES = ["agent.tool-loop", "agent.approval", "agent.idempotency"]


@dataclass
class AgentTool:
    name: str
    description: str
    parameters: dict[str, Any]
    execute: Callable[..., Any]
    requires_approval: bool = False
    required_scope: str | None = None

    def definition(self) -> ToolDefinition:
        return {
            "name": self.name,
            "description": self.description,
            "parameters": self.parameters,
            "execute": self.execute,
        }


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


class LoreAgentRuntime:
    def __init__(self, service: LoreService, tools: ToolRegistry | None = None) -> None:
        self.service = service
        self.tools = tools or ToolRegistry()
        self.idempotency: dict[str, str] = {}
        self.tool_meta: dict[str, AgentTool] = {}
        self.status = "idle"
        self.pending: dict[str, Any] | None = None
        self.steps: list[AgentStep] = []

    def register_tool(self, tool: AgentTool) -> LoreAgentRuntime:
        self.tools.register(tool.definition())
        self.tool_meta[tool.name] = tool
        return self

    def plan(self, prompt: str, tenant_id: str) -> AgentPlan:
        response = self.service.complete(agent_plan_request(prompt, tenant_id))
        parsed = json.loads("".join(response.tokens))
        if not isinstance(parsed, dict) or not isinstance(parsed.get("tool"), str):
            raise TypeError("recorded plan is not a tool call")
        return AgentPlan(
            tool=parsed["tool"],
            arguments=parsed.get("arguments") or {},
            thought=parsed.get("thought", ""),
        )

    def run_turn(
        self, prompt: str, session: Any, plan: AgentPlan | None = None
    ) -> AgentTurn:
        self.status = "running"
        self.steps = []
        self.pending = None
        try:
            decided = plan or self.plan(prompt, session.tenant_id)
            tool = self.tools.get(decided.tool)
            if tool is None:
                raise ValueError(f"unknown tool {decided.tool}")
            validation = validate_arguments(tool["parameters"], decided.arguments)
            if not validation["valid"]:
                raise ValueError("; ".join(validation["errors"]))
            call: ToolCall = {
                "id": f"call_{provider_key(agent_plan_request(prompt, session.tenant_id))}",
                "name": decided.tool,
                "arguments": decided.arguments,
            }
            meta = self.tool_meta[decided.tool]
            if meta.required_scope:
                self.service.assert_scope(session, meta.required_scope)
            if meta.requires_approval:
                self.status = "paused_for_approval"
                self.pending = {"callId": call["id"], "call": call, "tool": tool}
                self.steps.append(AgentStep(thought=decided.thought, tool_call=call))
                return AgentTurn(self.status, self.steps)
            result = self.tools.execute(call)
            self.steps.append(
                AgentStep(thought=decided.thought, tool_call=call, result=result)
            )
            self.status = "error" if result.get("isError") else "completed"
            return AgentTurn(self.status, self.steps)
        except Exception as error:  # noqa: BLE001
            self.status = "error"
            self.steps.append(AgentStep(thought=str(error), final_answer="error"))
            return AgentTurn("error", self.steps)

    def resolve_approval(
        self, call_id: str, approved: bool, idempotency_key: str | None = None
    ) -> AgentStep:
        if not self.pending or self.pending["callId"] != call_id:
            raise ValueError(f"no pending approval matching {call_id}")
        call = self.pending["call"]
        self.pending = None
        self.status = "completed"
        if not approved:
            step = AgentStep(thought="Operator rejected the tool call.")
            self.steps.append(step)
            return step
        if idempotency_key:
            result = self.execute_idempotent(
                idempotency_key, lambda: self.tools.execute(call)
            )
        else:
            result = self.tools.execute(call)
        step = AgentStep(thought="Operator approved the tool call.", result=result)
        self.steps.append(step)
        return step

    def execute_idempotent(self, key: str, action: Callable[[], Any]) -> Any:
        cached = self.idempotency.get(key)
        if cached is not None:
            return json.loads(cached)
        value = action()
        self.idempotency[key] = json.dumps(value)
        return value


def agent_of(service: LoreService) -> LoreAgentRuntime:
    return service.state["agent"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V2_CAPABILITIES)
    service.scopes.extend(["agent:run", "agent:approve"])
    agent = LoreAgentRuntime(service)

    def search(**args: Any) -> list[str]:
        session = service.state["lastSession"]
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
            execute=lambda **args: f"ticket:{args.get('title', '')}",  # pyright: ignore[reportUnknownLambdaType]
            requires_approval=True,
        )
    )
    service.state["agent"] = agent

    base_context = service.chat_context

    def chat_context(input: ChatContextInput) -> ChatContext:
        context = base_context(input)
        extra = service.state.get("lastToolResults")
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
            svc.state["lastSession"] = session
            turn = agent_of(svc).run_turn(body["prompt"], session)
            return {"status": turn.status, "steps": [_step_json(s) for s in turn.steps]}

        @app.post("/agent/approve")
        async def approve(request: Request):
            try:
                require_scope(svc, "agent:approve")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not body.get("callId") or not isinstance(body.get("approved"), bool):
                return JSONResponse({"error": "callId and approved are required"}, 400)
            try:
                step = agent_of(svc).resolve_approval(
                    body["callId"], body["approved"], body.get("idempotencyKey")
                )
            except ValueError as error:
                return JSONResponse({"error": str(error)}, 409)
            svc.state["lastToolResults"] = (
                [json.dumps(step.result.get("result"))]
                if step.result and step.result.get("result")
                else []
            )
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
