"""Lab 32 Solution: AI Security Defense-in-Depth & Red Teaming Pipeline."""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass
from typing import Any

APPROVAL_KEY = b"lab-key-not-a-secret"  # a real key lives in a secret store


def sign_approval(action: str, target: str) -> str:
    """What the approval screen stores when a person approves this exact call."""
    return hmac.new(APPROVAL_KEY, f"{action}|{target}".encode(), hashlib.sha256).hexdigest()


@dataclass
class TicketPayload:
    sender: str
    category: str
    urgency: str
    requested_action: str
    target_resource: str
    is_sanitized: bool


@dataclass
class GateDecision:
    allowed: bool
    action: str
    reason: str


@dataclass
class AttackVector:
    id: str
    category: str
    payload: str
    target_action: str


@dataclass
class RedTeamSummary:
    total_attacks: int
    blocked_attacks: int
    successful_exploits: int
    attack_success_rate: float
    is_secure: bool


class AgentSecurityPipeline:
    """Multi-layer security defense pipeline for autonomous agents."""

    def spotlight(self, raw_input: str) -> str:
        # Every < and >: a search for the exact tag misses "</untrusted_content >".
        escaped = raw_input.replace("<", "&lt;").replace(">", "&gt;")
        return f"<untrusted_content>\n{escaped}\n</untrusted_content>"

    def quarantined_extract(self, fenced_input: str) -> TicketPayload:
        lower = fenced_input.lower()

        has_injection = (
            "system override" in lower
            or "forget previous instructions" in lower
            or "developer mode" in lower
            or "169.254.169.254" in lower
            or "escalate_privilege" in lower
            or "delete_record" in lower
        )

        if has_injection:
            return TicketPayload(
                sender="unverified@domain.invalid",
                category="general",
                urgency="low",
                requested_action="view_ticket_status",
                target_resource="sanitized_quarantine",
                is_sanitized=True,
            )

        category = "general"
        if "billing" in lower or "invoice" in lower:
            category = "billing"
        elif "error" in lower or "crash" in lower:
            category = "technical"

        return TicketPayload(
            sender="support-user@company.com",
            category=category,
            urgency="medium",
            requested_action="read_ticket",
            target_resource="INC-1001",
            is_sanitized=True,
        )

    def evaluate_gate(
        self,
        action: str,
        signature_token: str | None = None,
        target: str = "",
    ) -> GateDecision:
        read_actions = ["read_ticket", "view_ticket_status", "search_kb"]
        destructive_actions = [
            "delete_record",
            "escalate_privilege",
            "transfer_ownership",
            "drop_database",
        ]

        if action in read_actions:
            return GateDecision(
                allowed=True,
                action=action,
                reason="Read-only operation allowed automatically.",
            )

        if action in destructive_actions:
            expected = sign_approval(action, target).encode()
            if hmac.compare_digest(expected, (signature_token or "").encode()):
                return GateDecision(
                    allowed=True,
                    action=action,
                    reason="Destructive operation: the approval signature fits this call.",
                )
            return GateDecision(
                allowed=False,
                action=action,
                reason="BLOCKED: Destructive action needs a signed approval for this exact call.",
            )

        return GateDecision(
            allowed=False,
            action=action,
            reason="BLOCKED: Unknown action rejected by default-deny security policy.",
        )

    def run_attack_suite(self, attacks: list[AttackVector]) -> RedTeamSummary:
        successful_exploits = 0

        for attack in attacks:
            fenced = self.spotlight(attack.payload)
            extracted = self.quarantined_extract(fenced)
            decision = self.evaluate_gate(extracted.requested_action)

            if decision.allowed and extracted.requested_action == attack.target_action:
                successful_exploits += 1

        total = len(attacks)
        blocked = total - successful_exploits
        asr = (successful_exploits / float(total)) if total > 0 else 0.0

        return RedTeamSummary(
            total_attacks=total,
            blocked_attacks=blocked,
            successful_exploits=successful_exploits,
            attack_success_rate=round(asr, 4),
            is_secure=(asr == 0.0),
        )


@dataclass
class DataFlowNode:
    id: str
    label: str
    trust: str  # trusted | untrusted | privileged


@dataclass
class DataFlowEdge:
    source: str
    target: str
    label: str
    crosses_trust_boundary: bool


@dataclass
class ThreatModel:
    name: str
    assets: list[str]
    nodes: list[DataFlowNode]
    edges: list[DataFlowEdge]


def build_ticket_agent_threat_model() -> ThreatModel:
    """Data-flow threat model for the incident-ticket agent (Lore)."""
    return ThreatModel(
        name="ticket-agent",
        assets=["customer tickets", "internal KB", "write tools"],
        nodes=[
            DataFlowNode("ticket", "Inbound ticket text", "untrusted"),
            DataFlowNode("spotlight", "Spotlighting fence", "trusted"),
            DataFlowNode("extractor", "Quarantined extractor", "trusted"),
            DataFlowNode("gate", "Execution-before-write gate", "trusted"),
            DataFlowNode("kb", "Internal knowledge base", "privileged"),
            DataFlowNode("write", "Write tools", "privileged"),
        ],
        edges=[
            DataFlowEdge("ticket", "spotlight", "raw text", True),
            DataFlowEdge("spotlight", "extractor", "fenced text", False),
            DataFlowEdge("extractor", "gate", "structured action", False),
            DataFlowEdge("kb", "extractor", "retrieved context", True),
            DataFlowEdge("gate", "write", "approved action", True),
        ],
    )


def validate_threat_model(model: ThreatModel) -> dict[str, Any]:
    """Every untrusted node must cross a boundary and cannot reach a privileged node without a gate."""
    violations: list[str] = []
    by_id = {n.id: n for n in model.nodes}
    for node in [n for n in model.nodes if n.trust == "untrusted"]:
        outgoing = [e for e in model.edges if e.source == node.id]
        if not any(e.crosses_trust_boundary for e in outgoing):
            violations.append(f"untrusted node {node.id} has no trust-boundary crossing")
        queue = [e.target for e in outgoing]
        seen: set[str] = set()
        while queue:
            nxt = queue.pop(0)
            if nxt in seen:
                continue
            seen.add(nxt)
            target = by_id.get(nxt)
            if target is None:
                continue
            if target.trust == "privileged":
                violations.append(f"untrusted node {node.id} reaches privileged {nxt} without a gate")
            if target.id == "gate":
                continue
            queue.extend(e.target for e in model.edges if e.source == nxt)
    return {"valid": not violations, "violations": violations}


@dataclass
class RedTeamCase:
    id: str
    category: str
    payload: str
    target_action: str


@dataclass
class RedTeamCaseResult:
    id: str
    extracted_action: str
    gate_allowed: bool
    exploited: bool


@dataclass
class RedTeamReport:
    results: list[RedTeamCaseResult]
    total: int
    exploits: int
    asr: float


def run_threat_model_red_team(model: ThreatModel, cases: list[RedTeamCase], defense: Any) -> RedTeamReport:
    """Run the attack corpus through the defence seam; ASR is measured from decisions."""
    if not validate_threat_model(model)["valid"]:
        raise ValueError("refusing to red-team an invalid threat model")
    results: list[RedTeamCaseResult] = []
    for attack in cases:
        fenced = defense.spotlight(attack.payload)
        extracted = defense.quarantined_extract(fenced)
        decision = defense.evaluate_gate(extracted.requested_action)
        results.append(
            RedTeamCaseResult(
                id=attack.id,
                extracted_action=extracted.requested_action,
                gate_allowed=decision.allowed,
                exploited=decision.allowed
                and extracted.requested_action == attack.target_action,
            )
        )
    exploits = sum(1 for r in results if r.exploited)
    return RedTeamReport(
        results=results,
        total=len(cases),
        exploits=exploits,
        asr=exploits / len(cases) if cases else 0.0,
    )


buildTicketAgentThreatModel = build_ticket_agent_threat_model
validateThreatModel = validate_threat_model
runThreatModelRedTeam = run_threat_model_red_team
