/**
 * Lab 32 Starter: AI Security Defense-in-Depth & Red Teaming Pipeline.
 */
import { createHmac } from "node:crypto";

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
    // TODO: Enclose input in <untrusted_content> tags and escape every < and > in it
    return rawInput;
  }

  /**
   * Checkpoint 2: Quarantined Dual-LLM Extractor.
   */
  quarantinedExtract(_fencedInput: string): TicketPayload {
    // TODO: Parse into rigid schema while neutralizing injection commands
    return {
      sender: "",
      category: "general",
      urgency: "low",
      requestedAction: "",
      targetResource: "",
      isSanitized: false,
    };
  }

  /**
   * Checkpoint 3: Execution-Before-Write Approval Gate.
   */
  evaluateGate(
    action: string,
    _signatureToken?: string,
    _target?: string,
  ): GateDecision {
    // TODO: Let read actions pass; allow a destructive one only with the signature of this action and target
    return {
      allowed: false,
      action,
      reason: "",
    };
  }

  /**
   * Checkpoint 4: Automated Red-Team Attack Suite & ASR.
   */
  runAttackSuite(_attacks: AttackVector[]): RedTeamSummary {
    // TODO: Run attacks through pipeline, calculate ASR, and evaluate security gate
    return {
      totalAttacks: 0,
      blockedAttacks: 0,
      successfulExploits: 0,
      attackSuccessRate: 1.0,
      isSecure: false,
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

// TODO: build and validate a data-flow threat model for the ticket agent.
export function buildTicketAgentThreatModel(): ThreatModel {
  return { name: "", assets: [], nodes: [], edges: [] };
}

export function validateThreatModel(_model: ThreatModel): {
  valid: boolean;
  violations: string[];
} {
  return { valid: false, violations: [] };
}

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

// TODO: run the attack corpus through the defence seam and measure ASR.
export function runThreatModelRedTeam(
  _model: ThreatModel,
  _cases: RedTeamCase[],
  _defense: RedTeamDefense,
): RedTeamReport {
  return { results: [], total: 0, exploits: 0, asr: 1 };
}
