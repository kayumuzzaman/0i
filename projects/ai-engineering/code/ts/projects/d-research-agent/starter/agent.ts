/**
 * DeepResearchAgent starter implementation.
 */

import type { ToolRegistry } from "../../../shared/agents/index.ts";
import { RecordedResearchProvider } from "./provider.ts";
import { createResearchToolRegistry } from "./tools.ts";
import type {
  CitationVerification,
  DeepResearchAgentOptions,
  EvidenceItem,
  ReflectionResult,
  ResearchPlan,
  ResearchProvider,
  ResearchReport,
  SearchResult,
  StepEvent,
} from "./types.ts";

export class DeepResearchAgent {
  private provider: ResearchProvider;
  private tools: ToolRegistry;
  private maxIterations: number;
  private searchLimit: number;
  private onStep?: (event: StepEvent) => void;

  constructor(options: DeepResearchAgentOptions) {
    this.provider = options.provider ?? new RecordedResearchProvider();
    this.tools =
      options.toolRegistry ?? createResearchToolRegistry(options.reader);
    this.maxIterations = options.maxIterations ?? 3;
    this.searchLimit = options.searchLimit ?? 3;
    this.onStep = options.onStep;
  }

  public getProvider(): ResearchProvider {
    return this.provider;
  }

  public getToolRegistry(): ToolRegistry {
    return this.tools;
  }

  async plan(_question: string): Promise<ResearchPlan> {
    throw new Error("Not implemented: Step 1: Implement planning");
  }

  async searchAndRead(
    _subqueries: readonly string[],
    _existingEvidence: readonly EvidenceItem[] = [],
  ): Promise<EvidenceItem[]> {
    throw new Error("Not implemented: Step 5: Implement searchAndRead");
  }

  async reflect(
    _question: string,
    _plan: ResearchPlan,
    _evidence: EvidenceItem[],
  ): Promise<ReflectionResult> {
    throw new Error("Not implemented: Step 6: Implement reflection");
  }

  async synthesize(
    _question: string,
    _plan: ResearchPlan,
    _evidence: EvidenceItem[],
  ): Promise<ResearchReport> {
    throw new Error("Not implemented: Step 7: Implement synthesis");
  }

  verifyCitations(
    _report: ResearchReport,
    _evidence: readonly EvidenceItem[],
  ): CitationVerification {
    throw new Error("Not implemented: Step 8: Implement verifyCitations");
  }

  async compareSearch(
    _query: string,
  ): Promise<{ corpusResults: SearchResult[]; hostedResults: SearchResult[] }> {
    throw new Error("Not implemented: Step 9: Implement compareSearch");
  }

  async run(_question: string): Promise<ResearchReport> {
    throw new Error("Not implemented: Step 10: Implement run");
  }
}
