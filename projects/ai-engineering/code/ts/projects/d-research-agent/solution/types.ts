/**
 * Type contracts for Project D: Deep Research Agent.
 */

import type { ToolRegistry } from "../../../shared/agents/index.ts";
import type { RetrievalUser } from "../../../shared/retrieval/index.ts";

export interface ResearchPlan {
  question: string;
  subqueries: string[];
  strategy: string;
}

export interface SearchResult {
  id: string;
  title: string;
  snippet: string;
  score: number;
  source: "corpus" | "hosted";
}

export interface EvidenceItem {
  docId: string;
  title: string;
  snippet: string;
  /** The whole document. A live model reads this; the recorded one needs only the id. */
  text?: string;
  query: string;
}

export interface ReflectionResult {
  isComplete: boolean;
  gaps: string[];
  followUpQueries: string[];
  critique: string;
}

export interface ReportSection {
  title: string;
  content: string;
  citations: string[];
}

export interface ReportReference {
  docId: string;
  title: string;
  quote?: string;
}

export interface ResearchReport {
  question: string;
  title: string;
  summary: string;
  sections: ReportSection[];
  references: ReportReference[];
  sourcesUsed: string[];
  rawMarkdown: string;
}

export interface CitationVerification {
  valid: boolean;
  citedDocIds: string[];
  /** Doc IDs cited in the report that were never gathered as evidence. */
  hallucinatedDocIds: string[];
  /**
   * Doc IDs whose reference `quote` is not a verbatim substring of the cited
   * source document's body. A non-empty list means a quote was fabricated or
   * paraphrased, which is the failure Project D exists to catch.
   */
  unverifiedQuotes: string[];
  /**
   * True when a verbatim authored quote (or gold answer) was found in any
   * provider request payload. Authored report text must never reach a model.
   */
  authoredTextInRequests: boolean;
}

export type StepType =
  | "planning"
  | "searching"
  | "reading"
  | "reflecting"
  | "synthesizing";

export interface StepEvent {
  step: StepType;
  detail: string;
  data?: unknown;
}

export interface DeepResearchAgentOptions {
  /** Who asks. The tools show this reader only the documents that they may read. */
  reader: RetrievalUser;
  provider?: ResearchProvider;
  toolRegistry?: ToolRegistry;
  maxIterations?: number;
  searchLimit?: number;
  onStep?: (event: StepEvent) => void;
}

export interface ProviderRequest {
  type: "plan" | "reflect" | "synthesize";
  payload: Record<string, unknown>;
  timestamp: string;
}

export interface ResearchProvider {
  requests: ProviderRequest[];
  plan(question: string): Promise<ResearchPlan>;
  reflect(
    question: string,
    plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ReflectionResult>;
  synthesize(
    question: string,
    plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ResearchReport>;
}
