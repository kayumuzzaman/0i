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

export const PATTERN_FIXTURES: Readonly<Record<string, AgentMessage>> = {};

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
