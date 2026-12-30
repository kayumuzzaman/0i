# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v2 = v1 + an agent loop with real tool execution.

The loop: ask the model for its next step, run the tool it names through the shared
ToolRegistry, append the result to the transcript and ask again, until the model gives an
answer or the step budget runs out. A write tool pauses the loop until a person of the
same tenant approves; the approved result goes back to the model and the loop goes on. An
approval that is sent twice returns the stored outcome instead of acting twice. Nothing
about a turn lives in a shared field: two users can run turns at the same time.

Every model call goes through the inherited `service.complete` seam, so it is recorded
offline. With LIVE=1 and no provider passed in, the service asks a local model through the
book's shared live switch instead (see Run the code).
"""

from __future__ import annotations

import hashlib
import json
import sys
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from shared.agents import ToolCall, ToolRegistry, ToolResult, validate_arguments
from shared.live import LiveProvider, live_provider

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

# How many model calls one turn may make before it stops without an answer.
DEFAULT_MAX_STEPS = 4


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
    """What the model decided for one step: a tool call, or the answer."""

    thought: str
    tool: str | None = None
    arguments: dict[str, Any] = field(default_factory=dict)
    answer: str | None = None
    # The model's reply as it came; it goes back into the transcript verbatim.
    raw: str | None = None
    # Set when the reply could not be read as either; it goes back to the model.
    error: str | None = None


@dataclass
class AgentTurn:
    turn_id: str
    status: str  # completed | paused_for_approval | budget_exhausted | error
    steps: list[AgentStep]
    answer: str | None = None


SEARCH_DOCS: dict[str, Any] = {
    "name": "search_docs",
    "description": "Read-only search of authorised documents",
    "parameters": {
        "type": "object",
        "properties": {"query": {"type": "string"}},
        "required": ["query"],
    },
}
DRAFT_TICKET: dict[str, Any] = {
    "name": "draft_ticket",
    "description": "Write a follow-up ticket (requires approval)",
    "parameters": {
        "type": "object",
        "properties": {"title": {"type": "string"}, "body": {"type": "string"}},
        "required": ["title", "body"],
    },
}
# The tools the model is told about. The default service offers exactly these two.
BUILTIN_TOOLS: list[dict[str, Any]] = [SEARCH_DOCS, DRAFT_TICKET]


def _dumps(value: Any) -> str:
    """JSON as JavaScript's JSON.stringify writes it, so both tracks send the same text."""
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def agent_system_prompt(tools: list[dict[str, Any]]) -> str:
    """The instructions of every step: the tools, and the one reply format the loop reads."""
    lines = [
        f"- {t['name']}: {t['description']}. Arguments: {_dumps(t['parameters'])}"
        for t in tools
    ]
    return "\n".join(
        [
            "You are Lore, Kestrel's knowledge assistant. You may use these tools:",
            *lines,
            "Reply with one JSON object and nothing else.",
            'To use a tool: {"thought": "...", "tool": "<name>", "arguments": {...}}',
            'To answer: {"thought": "...", "answer": "..."}',
            "Each tool result comes back to you as an Observation. Answer only from them.",
        ]
    )


def agent_plan_request(
    prompt: str,
    tenant_id: str,
    transcript: list[dict[str, str]] | None = None,
    tools: list[dict[str, Any]] | None = None,
) -> ProviderRequest:
    """The request for one step. The transcript holds every earlier reply and observation."""
    return ProviderRequest(
        purpose="agent-plan",
        model="lore-planner",
        tenant_id=tenant_id,
        messages=[
            {"role": "system", "content": agent_system_prompt(tools or BUILTIN_TOOLS)},
            {"role": "user", "content": prompt},
            *(transcript or []),
        ],
    )


def observation(n: int, tool: str, payload: Any) -> dict[str, str]:
    """What goes back to the model after step `n`. No random ids: a recording must match."""
    return {
        "role": "user",
        "content": f"Observation {n} from {tool}: {_dumps(payload)}",
    }


def parse_plan(raw: str) -> AgentPlan:
    """Read a reply as a plan. Models wrap JSON in prose or code fences, so cut it out."""
    start, end = raw.find("{"), raw.rfind("}")
    if start < 0 or end < start:
        raise ValueError("the reply holds no JSON object")
    try:
        parsed = json.loads(raw[start : end + 1])
    except json.JSONDecodeError:
        raise ValueError("the reply's JSON does not parse") from None
    if not isinstance(parsed, dict):
        raise TypeError("the reply is neither a tool call nor an answer")
    said = parsed.get("thought")
    thought = said if isinstance(said, str) else ""
    if isinstance(parsed.get("answer"), str):
        return AgentPlan(thought=thought, answer=parsed["answer"], raw=raw)
    if isinstance(parsed.get("tool"), str):
        args = parsed.get("arguments")
        return AgentPlan(
            thought=thought,
            tool=parsed["tool"],
            arguments=args if isinstance(args, dict) else {},
            raw=raw,
        )
    raise ValueError("the reply is neither a tool call nor an answer")


@dataclass
class TurnState:
    """One turn while it runs or waits. Kept with its approval, never in a shared field."""

    id: str
    prompt: str
    session: Any
    transcript: list[dict[str, str]] = field(default_factory=list)
    steps: list[AgentStep] = field(default_factory=list)


@dataclass
class ApprovalCase:
    """A write call that waits for a person's decision, or has had it."""

    call: ToolCall
    # Whose turn it was. Only this tenant may decide, and the tool runs as this user.
    session: Any
    decision: str = "waiting"
    # The key the call was approved with.
    key: str | None = None
    # The paused turn, when the call came from the loop (an MCP call has none).
    turn: TurnState | None = None
    # The reply that asked for the call, for the transcript.
    raw: str = ""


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


def _payload_of(result: ToolResult) -> Any:
    """What a tool result looks like to the model: the value, or the error."""
    return (
        {"error": result.get("error")}
        if result.get("isError")
        else result.get("result")
    )


def _plan_json(plan: AgentPlan) -> str:
    if plan.answer is not None:
        return _dumps({"thought": plan.thought, "answer": plan.answer})
    return _dumps(
        {"thought": plan.thought, "tool": plan.tool, "arguments": plan.arguments}
    )


class LoreAgentRuntime:
    def __init__(self, service: LoreService) -> None:
        self.service = service
        self.tools: dict[str, AgentTool] = {}
        self.max_steps = DEFAULT_MAX_STEPS
        self._approvals: dict[str, ApprovalCase] = {}
        self._idempotency: dict[str, IdempotencyRecord] = {}
        self._last_results: dict[str, list[str]] = {}

    def register_tool(self, tool: AgentTool) -> LoreAgentRuntime:
        self.tools[tool.name] = tool
        return self

    def tool_specs(self) -> list[dict[str, Any]]:
        """What the model is told about, in the order the tools were registered."""
        return [
            {"name": t.name, "description": t.description, "parameters": t.parameters}
            for t in self.tools.values()
        ]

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

    def plan(
        self, prompt: str, session: Any, transcript: list[dict[str, str]] | None = None
    ) -> AgentPlan:
        """One model call: the next step, read from the reply. No canned answer."""
        request = agent_plan_request(
            prompt, session.tenant_id, transcript or [], self.tool_specs()
        )
        response = self.service.complete(request, session)
        raw = "".join(response.tokens)
        try:
            return parse_plan(raw)
        except (ValueError, TypeError) as error:
            # A reply the loop cannot read is the model's mistake too: it is told, not crashed.
            return AgentPlan(thought="", raw=raw, error=str(error))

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

    def run_turn(self, prompt: str, session: Any) -> AgentTurn:
        return self._loop(TurnState(f"turn_{uuid.uuid4()}", prompt, session))

    def _remember(self, state: TurnState, raw: str, tool: str, payload: Any) -> None:
        """Put a step's reply and its observation into the transcript the model sees next."""
        state.transcript.append({"role": "assistant", "content": raw})
        state.transcript.append(observation(len(state.steps), tool, payload))

    # region loop
    def _loop(self, state: TurnState) -> AgentTurn:
        """Ask, act, observe, ask again: until an answer, a pause or the end of the budget."""
        try:
            while len(state.steps) < self.max_steps:
                decided = self.plan(state.prompt, state.session, state.transcript)
                raw = decided.raw if decided.raw is not None else _plan_json(decided)
                if decided.error is not None:
                    unread: ToolResult = {
                        "callId": "",
                        "name": "loop",
                        "result": None,
                        "error": decided.error,
                        "isError": True,
                    }
                    state.steps.append(AgentStep(thought="", result=unread))
                    self._remember(state, raw, "loop", _payload_of(unread))
                    continue
                if decided.answer is not None:
                    state.steps.append(
                        AgentStep(thought=decided.thought, final_answer=decided.answer)
                    )
                    return AgentTurn(state.id, "completed", state.steps, decided.answer)
                name, args = decided.tool or "", decided.arguments
                try:
                    call = self._prepare(name, args, state.session)
                except AccessDeniedError:
                    raise
                except Exception as error:  # noqa: BLE001
                    # A wrong call is the model's mistake to fix: it sees the error and tries again.
                    failed: ToolResult = {
                        "callId": "",
                        "name": name,
                        "result": None,
                        "error": str(error),
                        "isError": True,
                    }
                    state.steps.append(
                        AgentStep(
                            thought=decided.thought,
                            tool_call={"id": "", "name": name, "arguments": args},
                            result=failed,
                        )
                    )
                    self._remember(state, raw, name, _payload_of(failed))
                    continue
                tool = self.tools.get(name)
                if tool and tool.requires_approval:
                    self._approvals[call["id"]] = ApprovalCase(
                        call, state.session, turn=state, raw=raw
                    )
                    state.steps.append(
                        AgentStep(thought=decided.thought, tool_call=call)
                    )
                    return AgentTurn(state.id, "paused_for_approval", state.steps)
                result = self._execute(call, state.session)
                state.steps.append(
                    AgentStep(thought=decided.thought, tool_call=call, result=result)
                )
                self._remember(state, raw, name, _payload_of(result))
            return AgentTurn(state.id, "budget_exhausted", state.steps)
        except AccessDeniedError:
            # A refusal keeps its HTTP status; any other failure ends the turn as an error.
            raise
        except Exception as error:  # noqa: BLE001
            state.steps.append(AgentStep(thought=str(error), final_answer="error"))
            return AgentTurn(state.id, "error", state.steps)

    # endregion loop

    def _resume(
        self, found: ApprovalCase, payload: Any, result: ToolResult | None = None
    ) -> AgentTurn | None:
        """Give the outcome of a decided call back to the model, and let the turn go on."""
        state = found.turn
        if state is None:
            return None
        if result is not None and state.steps:
            state.steps[-1].result = result
        self._remember(state, found.raw, found.call["name"], payload)
        return self._loop(state)

    def resolve_approval(
        self,
        call_id: str,
        approved: bool,
        approver: Any,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        """Decide a waiting call. Returns `{"step": ..., "turn": ...}` as JSON-ready data."""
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
            step = AgentStep(thought="Operator rejected the tool call.")
            # The model is told, and may answer without the write.
            turn = self._resume(found, {"rejected": "the operator said no"})
            return _outcome_json(step, turn)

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

        def act() -> dict[str, Any]:
            # Before the tool runs, so that a second key cannot start it again.
            approve()
            result = self._execute(call, session)
            value = result.get("result")
            self._last_results[owner] = [json.dumps(value)] if value else []
            step = AgentStep(thought="Operator approved the tool call.", result=result)
            return _outcome_json(step, self._resume(found, _payload_of(result), result))

        outcome = self.execute_idempotent(
            key, [call["id"], call["name"], call["arguments"]], act
        )
        approve()
        return outcome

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


class LiveLoreProvider:
    """The capstone's seam over the book's shared live switch (`code/py/shared/live`).

    With LIVE=1 it asks a local model through an OpenAI-compatible endpoint (Ollama by
    default). The switch ignores LIVE=1 while pytest runs, so the checkpoints stay recorded.
    """

    def __init__(self, live: LiveProvider) -> None:
        self._live = live

    def complete(self, request: ProviderRequest) -> ProviderResponse:
        result = self._live.chat(request.messages)
        return ProviderResponse(
            provider=self._live.id,
            model=result["model"],
            tokens=[result["text"]],
            usage={
                "inputTokens": result["usage"]["inputTokens"],
                "outputTokens": result["usage"]["outputTokens"],
            },
            # A model on your own machine keeps nothing.
            retained=False,
        )


def agent_of(service: LoreService) -> LoreAgentRuntime:
    return service.state["agent"]


def create_service(**options: Any) -> LoreService:
    # Offline by default: the recorded seam. LIVE=1 with no provider asks a local model.
    live = live_provider() if options.get("provider") is None else None
    if live is not None:
        options = {**options, "provider": LiveLoreProvider(live)}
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

    agent.register_tool(AgentTool(**SEARCH_DOCS, execute=search))
    agent.register_tool(
        AgentTool(
            **DRAFT_TICKET,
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
            context.personal = True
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
            return _turn_json(agent_of(svc).run_turn(body["prompt"], session))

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
                return agent_of(svc).resolve_approval(
                    body["callId"],
                    body["approved"],
                    session,
                    body.get("idempotencyKey"),
                )
            except ApprovalError as error:
                return JSONResponse({"error": str(error)}, error.status)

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


def _turn_json(turn: AgentTurn) -> dict[str, Any]:
    body: dict[str, Any] = {
        "turnId": turn.turn_id,
        "status": turn.status,
        "steps": [_step_json(s) for s in turn.steps],
    }
    if turn.answer is not None:
        body["answer"] = turn.answer
    return body


def _outcome_json(step: AgentStep, turn: AgentTurn | None) -> dict[str, Any]:
    body: dict[str, Any] = {"step": _step_json(step)}
    if turn is not None:
        body["turn"] = _turn_json(turn)
    return body
