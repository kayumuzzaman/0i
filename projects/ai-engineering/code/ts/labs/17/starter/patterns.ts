/**
 * Lab 17 Starter: four workflow patterns driven by recorded model calls.
 *
 * TODO: wire each pattern to `RecordedPatternProvider` instead of keywords:
 * extract/plan, route, analyze/synthesize, evaluate/optimize.
 */

import {
  type AgentMessage,
  MockAgentProvider,
} from "../../../shared/agents/index.ts";

export interface IncidentInput {
  id: string;
  title: string;
  rawText: string;
}
export interface ExtractedIncident {
  incidentId: string;
  service: string;
  severity: "SEV1" | "SEV2" | "SEV3";
  symptom: string;
}
export interface MitigationPlan {
  incidentId: string;
  immediateAction: string;
  escalationTeam: string;
  estimatedTtrMinutes: number;
}
export interface ChainingResult {
  details: ExtractedIncident;
  plan: MitigationPlan;
}
export interface TicketInput {
  id: string;
  customerId: string;
  message: string;
}
export type TicketCategory = "billing" | "technical" | "access";
export interface RoutingResult {
  ticketId: string;
  category: TicketCategory;
  response: string;
  handledBy: string;
}
export interface LogBundle {
  incidentId: string;
  logsByService: Record<string, string[]>;
}
export interface ServiceAnalysis {
  service: string;
  errorCount: number;
  anomalyDetected: boolean;
  summary: string;
}
export interface ParallelAnalysisResult {
  incidentId: string;
  serviceAnalyses: ServiceAnalysis[];
  primarySuspectService: string;
  rootCauseHypothesis: string;
}
export interface RubricEvaluation {
  score: number;
  passed: boolean;
  hasTimeline: boolean;
  hasCustomerImpact: boolean;
  hasActionItems: boolean;
  hasNoBlameLanguage: boolean;
  feedback: string[];
}
export interface EvaluationStep {
  iteration: number;
  draft: string;
  evaluation: RubricEvaluation;
}
export interface EvaluatorOptimizerResult {
  finalDraft: string;
  converged: boolean;
  iterations: number;
  history: EvaluationStep[];
}

export class RecordedPatternProvider {
  public readonly calls: string[] = [];

  constructor(
    private readonly fixtures: Readonly<Record<string, AgentMessage>>,
  ) {}

  async next(key: string): Promise<AgentMessage> {
    this.calls.push(key);
    const fixture = this.fixtures[key];
    if (!fixture) throw new Error(`No recorded model response for: ${key}`);
    return new MockAgentProvider([fixture]).generateNext([
      { role: "user", content: key },
    ]);
  }
}

/** The recorded model replies, given: the tests read them from this file, so leave them as they are. */
const IMPROVED_DRAFT =
  "The incident happened because of a systemic configuration gap in deployment.\n" +
  "Timeline: 2026-11-21 14:00 UTC - Alerts; 14:25 UTC - Mitigated.\n" +
  "Impact: 4.2% of API requests experienced elevated latency.\n" +
  "Action Items: Add automated failover tests and improve alerts.";
const PERFECT_DRAFT =
  "Timeline: 2026-11-21 10:00 UTC - Alerts. Impact: 50 customers affected. " +
  "Action items: Patch cluster. Postmortem was blameless.";
const FLAWED_DRAFT =
  "The incident happened because of careless developer made a stupid mistake in deployment.";
export const PATTERN_FIXTURES: Readonly<Record<string, AgentMessage>> = {
  "extract:KES-INC-101": {
    role: "assistant",
    content: JSON.stringify({ service: "auth-service", severity: "SEV1" }),
  },
  "plan:auth-service:SEV1": {
    role: "assistant",
    content: JSON.stringify({
      immediateAction: "Drain affected pods and verify token signing keys.",
      escalationTeam: "Security & Identity",
      estimatedTtrMinutes: 15,
    }),
  },
  "extract:KES-INC-102": {
    role: "assistant",
    content: JSON.stringify({ service: "billing-db", severity: "SEV2" }),
  },
  "plan:billing-db:SEV2": {
    role: "assistant",
    content: JSON.stringify({
      immediateAction:
        "Terminate long-running lock queries and scale read replicas.",
      escalationTeam: "Database Reliability",
      estimatedTtrMinutes: 60,
    }),
  },
  "route:TCK-001": {
    role: "assistant",
    content: JSON.stringify({ category: "billing" }),
  },
  "route:TCK-002": {
    role: "assistant",
    content: JSON.stringify({ category: "access" }),
  },
  "route:TCK-003": {
    role: "assistant",
    content: JSON.stringify({ category: "technical" }),
  },
  "analyze:api-gateway": {
    role: "assistant",
    content: JSON.stringify({
      errorCount: 0,
      anomalyDetected: false,
      summary:
        "Service api-gateway healthy. 2 lines checked with no critical errors.",
    }),
  },
  "analyze:auth-service": {
    role: "assistant",
    content: JSON.stringify({
      errorCount: 0,
      anomalyDetected: false,
      summary:
        "Service auth-service healthy. 2 lines checked with no critical errors.",
    }),
  },
  "analyze:billing-db": {
    role: "assistant",
    content: JSON.stringify({
      errorCount: 3,
      anomalyDetected: true,
      summary:
        "Service billing-db showed 3 anomalies/errors across 3 inspected log records.",
    }),
  },
  "synthesize:billing-db:3": {
    role: "assistant",
    content: JSON.stringify({
      primarySuspectService: "billing-db",
      rootCauseHypothesis:
        "Root cause originated in billing-db with 3 detected fault signatures.",
    }),
  },
  [`evaluate:${FLAWED_DRAFT}`]: {
    role: "assistant",
    content: JSON.stringify({
      score: 25,
      passed: false,
      hasTimeline: false,
      hasCustomerImpact: false,
      hasActionItems: false,
      hasNoBlameLanguage: false,
      feedback: [
        "Missing explicit incident timeline with UTC timestamps.",
        "Missing clear customer impact statement.",
        "Missing preventative action items or next steps.",
        "Contains blame-oriented language.",
      ],
    }),
  },
  [`optimize:${FLAWED_DRAFT}`]: {
    role: "assistant",
    content: JSON.stringify({ draft: IMPROVED_DRAFT }),
  },
  [`evaluate:${IMPROVED_DRAFT}`]: {
    role: "assistant",
    content: JSON.stringify({
      score: 100,
      passed: true,
      hasTimeline: true,
      hasCustomerImpact: true,
      hasActionItems: true,
      hasNoBlameLanguage: true,
      feedback: [],
    }),
  },
  [`evaluate:${PERFECT_DRAFT}`]: {
    role: "assistant",
    content: JSON.stringify({
      score: 100,
      passed: true,
      hasTimeline: true,
      hasCustomerImpact: true,
      hasActionItems: true,
      hasNoBlameLanguage: true,
      feedback: [],
    }),
  },
};

export function createRecordedProvider(
  fixtures: Readonly<Record<string, AgentMessage>> = PATTERN_FIXTURES,
): RecordedPatternProvider {
  return new RecordedPatternProvider(fixtures);
}

export async function extractIncidentDetails(
  input: IncidentInput,
  provider: RecordedPatternProvider,
): Promise<ExtractedIncident> {
  void input;
  void provider;
  throw new Error("TODO: implement extractIncidentDetails in the starter");
}

export async function generateMitigationPlan(
  details: ExtractedIncident,
  provider: RecordedPatternProvider,
): Promise<MitigationPlan> {
  void details;
  void provider;
  throw new Error("TODO: implement generateMitigationPlan in the starter");
}

export async function runPromptChaining(
  input: IncidentInput,
  provider = createRecordedProvider(),
): Promise<ChainingResult> {
  void input;
  void provider;
  throw new Error("TODO: implement runPromptChaining in the starter");
}

export async function runRouting(
  ticket: TicketInput,
  provider = createRecordedProvider(),
): Promise<RoutingResult> {
  void ticket;
  void provider;
  throw new Error("TODO: implement runRouting in the starter");
}

export async function analyzeServiceLog(
  service: string,
  lines: readonly string[],
  provider: RecordedPatternProvider,
): Promise<ServiceAnalysis> {
  void service;
  void lines;
  void provider;
  throw new Error("TODO: implement analyzeServiceLog in the starter");
}

export function synthesizeAnalyses(
  incidentId: string,
  analyses: readonly ServiceAnalysis[],
  hypothesis: string,
): ParallelAnalysisResult {
  void incidentId;
  void analyses;
  void hypothesis;
  throw new Error("TODO: implement synthesizeAnalyses in the starter");
}

export async function runParallelLogAnalysis(
  bundle: LogBundle,
  provider = createRecordedProvider(),
): Promise<ParallelAnalysisResult> {
  void bundle;
  void provider;
  throw new Error("TODO: implement runParallelLogAnalysis in the starter");
}

export async function evaluateIncidentDraft(
  draft: string,
  provider: RecordedPatternProvider,
): Promise<RubricEvaluation> {
  void draft;
  void provider;
  throw new Error("TODO: implement evaluateIncidentDraft in the starter");
}

export async function optimizeIncidentDraft(
  draft: string,
  provider: RecordedPatternProvider,
): Promise<string> {
  void draft;
  void provider;
  throw new Error("TODO: implement optimizeIncidentDraft in the starter");
}

export async function runEvaluatorOptimizer(
  initialDraft: string,
  maxIterations = 3,
  provider = createRecordedProvider(),
): Promise<EvaluatorOptimizerResult> {
  void initialDraft;
  void maxIterations;
  void provider;
  throw new Error("TODO: implement runEvaluatorOptimizer in the starter");
}
