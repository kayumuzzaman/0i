/**
 * Provider interface for Project D (starter).
 *
 * The recorded reasoning fixtures live with the reference solution, not here:
 * handing the reader a starter that re-exports the solution would hand them
 * every finished report. Implement your own recorded provider in this file,
 * or inject one through DeepResearchAgent's `provider` option.
 */

import type {
  EvidenceItem,
  ProviderRequest,
  ReflectionResult,
  ResearchPlan,
  ResearchProvider,
  ResearchReport,
} from "./types.ts";

/** No fixtures are shipped in the starter; add your own EXAMPLE recordings. */
export const RECORDED_TOPICS: readonly never[] = [];

export class RecordedResearchProvider implements ResearchProvider {
  public requests: ProviderRequest[] = [];

  async plan(_question: string): Promise<ResearchPlan> {
    throw new Error("Not implemented: provide a recorded research plan");
  }

  async reflect(
    _question: string,
    _plan: ResearchPlan,
    _evidence: EvidenceItem[],
  ): Promise<ReflectionResult> {
    throw new Error("Not implemented: provide recorded reflection");
  }

  async synthesize(
    _question: string,
    _plan: ResearchPlan,
    _evidence: EvidenceItem[],
  ): Promise<ResearchReport> {
    throw new Error("Not implemented: provide a recorded report");
  }
}
