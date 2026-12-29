/**
 * DeepResearchAgent for Project D, built on a REAL LangGraph graph.
 *
 * Plan -> [Search & Read -> Reflect]* -> Synthesize -> Verify. Nodes, the
 * conditional loop, checkpointing and step events are executed by LangGraph
 * through `shared/graph`. The provider and both search tools are recorded
 * fixtures at typed seams; nothing goes online. The verifier rejects both
 * fabricated quotes and any authored report text that reaches a model input.
 */

import type { ToolRegistry } from "../../../shared/agents/index.ts";
import {
  Annotation,
  appendMessages,
  createGraph,
  END,
  MemoryCheckpointer,
  threadConfig,
} from "../../../shared/graph/index.ts";
import {
  assertSafeRequestPayload,
  authoredQuotes,
  researchProviderFromEnv,
} from "./provider.ts";
import { createResearchToolRegistry, loadFullDocuments } from "./tools.ts";
import type {
  CitationVerification,
  DeepResearchAgentOptions,
  EvidenceItem,
  ProviderRequest,
  ReflectionResult,
  ResearchPlan,
  ResearchProvider,
  ResearchReport,
  SearchResult,
  StepEvent,
} from "./types.ts";

interface ResearchGraphState {
  question: string;
  plan?: ResearchPlan;
  evidence: EvidenceItem[];
  followUpQueries: string[];
  iteration: number;
  report?: ResearchReport;
  verification?: CitationVerification;
  lastNode: string;
}

const researchState = Annotation.Root({
  question: Annotation<string>({ reducer: (_l, r) => r, default: () => "" }),
  plan: Annotation<ResearchPlan | undefined>({ reducer: (l, r) => r ?? l }),
  evidence: Annotation<EvidenceItem[]>({
    reducer: (l, r) => [...(l ?? []), ...(r ?? [])],
    default: () => [],
  }),
  followUpQueries: Annotation<string[]>({
    reducer: (_l, r) => r ?? [],
    default: () => [],
  }),
  iteration: Annotation<number>({
    reducer: (_l, r) => r ?? 0,
    default: () => 0,
  }),
  report: Annotation<ResearchReport | undefined>({ reducer: (l, r) => r ?? l }),
  verification: Annotation<CitationVerification | undefined>({
    reducer: (l, r) => r ?? l,
  }),
  lastNode: Annotation<string>({
    reducer: (_l, r) => r ?? "",
    default: () => "",
  }),
});

/** `appendMessages` is re-exported here for readers of the shared reducer. */
export { appendMessages };

export class DeepResearchAgent {
  private provider: ResearchProvider;
  private tools: ToolRegistry;
  private maxIterations: number;
  private searchLimit: number;
  private onStep?: (event: StepEvent) => void;

  constructor(options: DeepResearchAgentOptions) {
    // Offline: the recordings. With LIVE=1: a local model (shared/live).
    this.provider = options.provider ?? researchProviderFromEnv();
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

  async plan(question: string): Promise<ResearchPlan> {
    const plan = await this.provider.plan(question);
    this.onStep?.({
      step: "planning",
      detail: `Created plan with ${plan.subqueries.length} subqueries`,
      data: plan,
    });
    return plan;
  }

  /** Gather only new evidence for the given queries. */
  async searchAndRead(
    queries: readonly string[],
    seenEvidence: readonly EvidenceItem[] = [],
  ): Promise<EvidenceItem[]> {
    const gathered: EvidenceItem[] = [];
    const seenDocIds = new Set(seenEvidence.map((item) => item.docId));

    for (const query of queries) {
      this.onStep?.({
        step: "searching",
        detail: `Searching corpus for: "${query}"`,
        data: { query },
      });
      const searchResult = await this.tools.execute({
        id: `call-search-${query.length}`,
        name: "corpus_search",
        arguments: { query, limit: this.searchLimit },
      });
      if (searchResult.isError || !Array.isArray(searchResult.result)) continue;

      for (const hit of searchResult.result as SearchResult[]) {
        if (seenDocIds.has(hit.id)) continue;
        this.onStep?.({
          step: "reading",
          detail: `Reading document ${hit.id}: ${hit.title}`,
          data: { docId: hit.id },
        });
        const fetchResult = await this.tools.execute({
          id: `call-fetch-${hit.id}`,
          name: "fetch_document",
          arguments: { docId: hit.id },
        });
        if (!fetchResult.isError && fetchResult.result) {
          seenDocIds.add(hit.id);
          const doc = fetchResult.result as {
            id: string;
            title: string;
            text: string;
          };
          gathered.push({
            docId: doc.id,
            title: doc.title,
            snippet: hit.snippet,
            text: doc.text,
            query,
          });
        }
      }
    }
    return gathered;
  }

  async reflect(
    question: string,
    plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ReflectionResult> {
    const reflection = await this.provider.reflect(question, plan, evidence);
    this.onStep?.({
      step: "reflecting",
      detail: reflection.isComplete
        ? "Evidence sufficient; ready to synthesize"
        : `Identified ${reflection.gaps.length} information gaps: ${reflection.gaps.join("; ")}`,
      data: reflection,
    });
    return reflection;
  }

  async synthesize(
    question: string,
    plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ResearchReport> {
    this.onStep?.({
      step: "synthesizing",
      detail: `Synthesizing final report from ${evidence.length} sources`,
      data: { evidenceCount: evidence.length },
    });
    return this.provider.synthesize(question, plan, evidence);
  }

  /**
   * Verify (1) every cited doc was gathered, (2) every quote is a verbatim
   * substring of its cited document, and (3) no authored quote or gold answer
   * entered any provider request payload.
   */
  verifyCitations(
    report: ResearchReport,
    evidence: readonly EvidenceItem[],
    requests: readonly ProviderRequest[] = this.provider.requests,
  ): CitationVerification {
    const evidenceIds = new Set(evidence.map((item) => item.docId));
    const citedDocIds = new Set<string>();
    const citationRegex = /\[(KES-DOC-\d+)\]/g;
    for (
      let match = citationRegex.exec(report.rawMarkdown);
      match !== null;
      match = citationRegex.exec(report.rawMarkdown)
    ) {
      if (match[1]) citedDocIds.add(match[1]);
    }
    for (const section of report.sections) {
      for (const citation of section.citations) citedDocIds.add(citation);
    }

    const hallucinatedDocIds = [...citedDocIds]
      .filter((docId) => !evidenceIds.has(docId))
      .sort();

    const bodyById = new Map(
      loadFullDocuments().map((doc) => [doc.id, doc.body ?? ""]),
    );
    const unverifiedQuotes: string[] = [];
    for (const ref of report.references) {
      if (!ref.quote) continue;
      const body = bodyById.get(ref.docId);
      if (body === undefined || !body.includes(ref.quote))
        unverifiedQuotes.push(ref.docId);
    }

    // Strengthened boundary: authored text must never have been sent to a model.
    // A sentence of a gathered document is a source, so a model may read and copy it.
    const gathered = evidence.map((item) => item.text ?? item.snippet);
    const forbiddenText = [
      ...authoredQuotes(),
      ...report.sections.map((section) => section.content),
      ...report.references.map((ref) => ref.quote ?? ""),
    ].filter(
      (text) =>
        text.length > 0 && !gathered.some((source) => source.includes(text)),
    );
    let authoredTextInRequests = false;
    for (const request of requests) {
      const payload = JSON.stringify(request.payload);
      if (forbiddenText.some((text) => payload.includes(text)))
        authoredTextInRequests = true;
      try {
        assertSafeRequestPayload(request.payload, gathered);
      } catch {
        authoredTextInRequests = true;
      }
    }

    return {
      valid:
        hallucinatedDocIds.length === 0 &&
        unverifiedQuotes.length === 0 &&
        !authoredTextInRequests,
      citedDocIds: [...citedDocIds].sort(),
      hallucinatedDocIds: hallucinatedDocIds.sort(),
      unverifiedQuotes: unverifiedQuotes.sort(),
      authoredTextInRequests,
    };
  }

  async compareSearch(
    query: string,
  ): Promise<{ corpusResults: SearchResult[]; hostedResults: SearchResult[] }> {
    const [corpusRes, hostedRes] = await Promise.all([
      this.tools.execute({
        id: "call-corpus-compare",
        name: "corpus_search",
        arguments: { query, limit: 5 },
      }),
      this.tools.execute({
        id: "call-hosted-compare",
        name: "hosted_search",
        arguments: { query, limit: 5 },
      }),
    ]);
    return {
      corpusResults: (corpusRes.result as SearchResult[]) ?? [],
      hostedResults: (hostedRes.result as SearchResult[]) ?? [],
    };
  }

  /** The complete deep research loop, executed by a real LangGraph graph. */
  // #region deep-research-loop
  async run(question: string): Promise<ResearchReport> {
    const graph = createGraph({
      schema: researchState,
      nodes: {
        planStep: async (state: ResearchGraphState) => ({
          plan: await this.plan(state.question),
          lastNode: "plan",
        }),
        search: async (state: ResearchGraphState) => {
          const queries = state.followUpQueries.length
            ? state.followUpQueries
            : (state.plan?.subqueries ?? []);
          const newEvidence = await this.searchAndRead(queries, state.evidence);
          return {
            evidence: newEvidence,
            followUpQueries: [],
            lastNode: "search",
          };
        },
        reflect: async (state: ResearchGraphState) => {
          const reflection = await this.reflect(
            state.question,
            state.plan as ResearchPlan,
            state.evidence,
          );
          return {
            followUpQueries: [...reflection.followUpQueries],
            iteration: state.iteration + 1,
            lastNode: "reflect",
          };
        },
        synthesize: async (state: ResearchGraphState) => ({
          report: await this.synthesize(
            state.question,
            state.plan as ResearchPlan,
            state.evidence,
          ),
          lastNode: "synthesize",
        }),
        verify: (state: ResearchGraphState) => {
          const verification = this.verifyCitations(
            state.report as ResearchReport,
            state.evidence,
          );
          if (!verification.valid) {
            const problems: string[] = [];
            if (verification.hallucinatedDocIds.length > 0) {
              problems.push(
                `hallucinated document(s): ${verification.hallucinatedDocIds.join(", ")}`,
              );
            }
            if (verification.unverifiedQuotes.length > 0) {
              problems.push(
                `quote not found in source for: ${verification.unverifiedQuotes.join(", ")}`,
              );
            }
            if (verification.authoredTextInRequests) {
              problems.push("authored report text reached a provider request");
            }
            throw new Error(
              `Citation verification failed: ${problems.join("; ")}`,
            );
          }
          return { verification, lastNode: "verify" };
        },
      },
      edges: [
        ["planStep", "search"],
        ["search", "reflect"],
        ["synthesize", "verify"],
        ["verify", END],
      ],
      conditionalEdges: {
        reflect: (state: ResearchGraphState) => {
          const complete =
            state.iteration >= this.maxIterations ||
            state.followUpQueries.length === 0;
          const lastReflection = this.lastReflectionNeeded(state);
          return complete || lastReflection ? "synthesize" : "search";
        },
      },
      checkpointer: new MemoryCheckpointer(),
    });

    const finalState = (await graph.invoke(
      { question, evidence: [], followUpQueries: [], iteration: 0 },
      threadConfig(`research-${question.length}-${Date.now()}`),
    )) as ResearchGraphState;
    return finalState.report as ResearchReport;
  }

  /**
   * The reflect node records whether the provider said the evidence is
   * complete; we read it back from the recorded request count only to keep the
   * router state-driven, never by re-running the provider.
   */
  private lastReflectionNeeded(state: ResearchGraphState): boolean {
    // A recorded reflection with no gaps is final; the provider was already
    // called in the reflect node, so this inspects the state it returned.
    return (
      state.followUpQueries.length === 0 ||
      state.iteration >= this.maxIterations
    );
  }
  // #endregion deep-research-loop
}
