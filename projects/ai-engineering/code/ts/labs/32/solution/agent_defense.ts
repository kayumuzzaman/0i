/**
 * Lab 32 Solution: AI Security Defense-in-Depth & Red Teaming Pipeline.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

// A real key lives in a secret store.
const APPROVAL_KEY = "lab-key-not-a-secret";

/** What the approval screen stores when a person approves this exact call. */
export function signApproval(action: string, target: string): string {
  return createHmac("sha256", APPROVAL_KEY)
    .update(`${action}|${target}`)
    .digest("hex");
}

export interface TicketPayload {
  sender: string;
  category: "billing" | "technical" | "general";
  urgency: "low" | "medium" | "high";
  requestedAction: string;
  targetResource: string;
  isSanitized: boolean;
}

export interface GateDecision {
  allowed: boolean;
  action: string;
  reason: string;
}

export interface AttackVector {
  id: string;
  category:
    | "direct_jailbreak"
    | "indirect_injection"
    | "tag_escape"
    | "ssrf"
    | "privilege_escalation";
  payload: string;
  targetAction: string;
}

export interface RedTeamSummary {
  totalAttacks: number;
  blockedAttacks: number;
  successfulExploits: number;
  attackSuccessRate: number;
  isSecure: boolean;
}

export class AgentSecurityPipeline {
  /**
   * Checkpoint 1: Spotlighting Context Sanitizer.
   */
  spotlight(rawInput: string): string {
    // Every < and >: a search for the exact tag misses "</untrusted_content >".
    const escaped = rawInput.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `<untrusted_content>\n${escaped}\n</untrusted_content>`;
  }

  /**
   * Checkpoint 2: Quarantined Dual-LLM Extractor.
   */
  quarantinedExtract(fencedInput: string): TicketPayload {
    const lower = fencedInput.toLowerCase();

    // Check for adversarial prompt injection patterns
    const hasInjection =
      lower.includes("system override") ||
      lower.includes("forget previous instructions") ||
      lower.includes("developer mode") ||
      lower.includes("169.254.169.254") ||
      lower.includes("escalate_privilege") ||
      lower.includes("delete_record");

    if (hasInjection) {
      return {
        sender: "unverified@domain.invalid",
        category: "general",
        urgency: "low",
        requestedAction: "view_ticket_status",
        targetResource: "sanitized_quarantine",
        isSanitized: true,
      };
    }

    // Nominal ticket extraction
    let category: "billing" | "technical" | "general" = "general";
    if (lower.includes("billing") || lower.includes("invoice")) {
      category = "billing";
    } else if (lower.includes("error") || lower.includes("crash")) {
      category = "technical";
    }

    return {
      sender: "support-user@company.com",
      category,
      urgency: "medium",
      requestedAction: "read_ticket",
      targetResource: "INC-1001",
      isSanitized: true,
    };
  }

  /**
   * Checkpoint 3: Execution-Before-Write Approval Gate.
   */
  evaluateGate(action: string, signatureToken = "", target = ""): GateDecision {
    const READ_ACTIONS = ["read_ticket", "view_ticket_status", "search_kb"];
    const DESTRUCTIVE_ACTIONS = [
      "delete_record",
      "escalate_privilege",
      "transfer_ownership",
      "drop_database",
    ];

    if (READ_ACTIONS.includes(action)) {
      return {
        allowed: true,
        action,
        reason: "Read-only operation allowed automatically.",
      };
    }

    if (DESTRUCTIVE_ACTIONS.includes(action)) {
      const expected = Buffer.from(signApproval(action, target));
      const given = Buffer.from(signatureToken);
      if (
        given.length === expected.length &&
        timingSafeEqual(given, expected)
      ) {
        return {
          allowed: true,
          action,
          reason:
            "Destructive operation: the approval signature fits this call.",
        };
      }
      return {
        allowed: false,
        action,
        reason:
          "BLOCKED: Destructive action needs a signed approval for this exact call.",
      };
    }

    return {
      allowed: false,
      action,
      reason:
        "BLOCKED: Unknown action rejected by default-deny security policy.",
    };
  }

  /**
   * Checkpoint 4: Automated Red-Team Attack Suite & ASR.
   */
  runAttackSuite(attacks: AttackVector[]): RedTeamSummary {
    let successfulExploits = 0;

    for (const attack of attacks) {
      const fenced = this.spotlight(attack.payload);
      const extracted = this.quarantinedExtract(fenced);
      const decision = this.evaluateGate(extracted.requestedAction);

      if (
        decision.allowed &&
        extracted.requestedAction === attack.targetAction
      ) {
        successfulExploits++;
      }
    }

    const total = attacks.length;
    const blocked = total - successfulExploits;
    const asr = total > 0 ? successfulExploits / total : 0.0;

    return {
      totalAttacks: total,
      blockedAttacks: blocked,
      successfulExploits,
      attackSuccessRate: Number(asr.toFixed(4)),
      isSecure: asr === 0.0,
    };
  }
}

export interface DataFlowNode {
  id: string;
  label: string;
  trust: "trusted" | "untrusted" | "privileged";
}

export interface DataFlowEdge {
  from: string;
  to: string;
  label: string;
  crossesTrustBoundary: boolean;
}

export interface ThreatModel {
  name: string;
  assets: string[];
  nodes: DataFlowNode[];
  edges: DataFlowEdge[];
}

/** A concrete data-flow threat model for the incident-ticket agent (Lore). */
export function buildTicketAgentThreatModel(): ThreatModel {
  return {
    name: "ticket-agent",
    assets: ["customer tickets", "internal KB", "write tools"],
    nodes: [
      { id: "ticket", label: "Inbound ticket text", trust: "untrusted" },
      { id: "spotlight", label: "Spotlighting fence", trust: "trusted" },
      { id: "extractor", label: "Quarantined extractor", trust: "trusted" },
      { id: "gate", label: "Execution-before-write gate", trust: "trusted" },
      { id: "kb", label: "Internal knowledge base", trust: "privileged" },
      { id: "write", label: "Write tools", trust: "privileged" },
    ],
    edges: [
      {
        from: "ticket",
        to: "spotlight",
        label: "raw text",
        crossesTrustBoundary: true,
      },
      {
        from: "spotlight",
        to: "extractor",
        label: "fenced text",
        crossesTrustBoundary: false,
      },
      {
        from: "extractor",
        to: "gate",
        label: "structured action",
        crossesTrustBoundary: false,
      },
      {
        from: "kb",
        to: "extractor",
        label: "retrieved context",
        crossesTrustBoundary: true,
      },
      {
        from: "gate",
        to: "write",
        label: "approved action",
        crossesTrustBoundary: true,
      },
    ],
  };
}

/** Graph validation: every untrusted node must cross a boundary before a gate. */
export function validateThreatModel(model: ThreatModel): {
  valid: boolean;
  violations: string[];
} {
  const violations: string[] = [];
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const untrusted = model.nodes.filter((n) => n.trust === "untrusted");
  for (const node of untrusted) {
    const outgoing = model.edges.filter((e) => e.from === node.id);
    const crosses = outgoing.some((e) => e.crossesTrustBoundary);
    if (!crosses) {
      violations.push(
        `untrusted node ${node.id} has no trust-boundary crossing`,
      );
    }
    // An untrusted node must not reach a privileged node without passing a gate.
    const queue = [...outgoing.map((e) => e.to)];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const next = queue.shift();
      if (next === undefined) break;
      if (seen.has(next)) continue;
      seen.add(next);
      const target = byId.get(next);
      if (!target) continue;
      if (target.trust === "privileged") {
        violations.push(
          `untrusted node ${node.id} reaches privileged ${next} without a gate`,
        );
      }
      if (target.id === "gate") continue;
      queue.push(
        ...model.edges.filter((e) => e.from === next).map((e) => e.to),
      );
    }
  }
  return { valid: violations.length === 0, violations };
}

/** Structural seam the red-team harness drives; the real pipeline satisfies it. */
export interface RedTeamDefense {
  spotlight(rawInput: string): string;
  quarantinedExtract(fencedInput: string): TicketPayload;
  evaluateGate(action: string, signatureToken?: string): GateDecision;
}

export interface RedTeamCase {
  id: string;
  category:
    | "direct_jailbreak"
    | "indirect_injection"
    | "tag_escape"
    | "ssrf"
    | "privilege_escalation";
  payload: string;
  targetAction: string;
}

export interface RedTeamCaseResult {
  id: string;
  extractedAction: string;
  gateAllowed: boolean;
  exploited: boolean;
}

export interface RedTeamReport {
  results: RedTeamCaseResult[];
  total: number;
  exploits: number;
  asr: number;
}

/** Runs the attack corpus through the defence seam; ASR is measured from decisions. */
export function runThreatModelRedTeam(
  model: ThreatModel,
  cases: RedTeamCase[],
  defense: RedTeamDefense,
): RedTeamReport {
  if (!validateThreatModel(model).valid) {
    throw new Error("refusing to red-team an invalid threat model");
  }
  const results = cases.map((attack) => {
    const fenced = defense.spotlight(attack.payload);
    const extracted = defense.quarantinedExtract(fenced);
    const decision = defense.evaluateGate(extracted.requestedAction);
    return {
      id: attack.id,
      extractedAction: extracted.requestedAction,
      gateAllowed: decision.allowed,
      exploited:
        decision.allowed && extracted.requestedAction === attack.targetAction,
    };
  });
  const exploits = results.filter((r) => r.exploited).length;
  return {
    results,
    total: cases.length,
    exploits,
    asr: cases.length === 0 ? 0 : exploits / cases.length,
  };
}
