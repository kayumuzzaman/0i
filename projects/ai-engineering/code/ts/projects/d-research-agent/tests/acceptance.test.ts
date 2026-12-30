/**
 * Acceptance tests for Project D: Deep Research Agent.
 *
 * Runs offline with cached Kestrel corpus and recorded provider reasoning.
 * Global fetch is replaced with a tripwire so any real network call fails.
 */

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as AgentModule from "../solution/agent.ts";
import type * as ProviderModule from "../solution/provider.ts";
import type * as ToolsModule from "../solution/tools.ts";
import type * as TypesModule from "../solution/types.ts";

const agentModule = await load<typeof AgentModule>("agent");
const providerModule = await load<typeof ProviderModule>("provider");
const toolsModule = await load<typeof ToolsModule>("tools");
const _typesModule = await load<typeof TypesModule>("types");

const { DeepResearchAgent } = agentModule;
const { RecordedResearchProvider, RECORDED_TOPICS, authoredQuotes } =
  providerModule;
const { createResearchToolRegistry, createCorpusSearchTool } = toolsModule;

/** An operator of the platform tenant: the recorded reports cite documents of two groups. */
const reader = {
  tenantId: "kestrel-platform",
  accessGroups: ["engineering", "support", "security", "finance"],
};

let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchSpy = vi.fn(() => {
    throw new Error("Network call attempted during offline acceptance test");
  });
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  expect(fetchSpy).not.toHaveBeenCalled();
});

describe("Project D: Deep Research Agent Acceptance", () => {
  it("test_research_agent_executes_plan_search_reflect_synthesize: end-to-end workflow runs successfully", async () => {
    const stepsSeen: string[] = [];
    const agent = new DeepResearchAgent({
      reader,
      onStep: (e) => stepsSeen.push(e.step),
    });

    const question =
      "Analyze the Kestrel platform incident response procedures and webhook reliability architecture";
    const report = await agent.run(question);

    expect(report).toBeDefined();
    expect(report.title).toContain("Kestrel Platform Architecture");
    expect(report.sections.length).toBeGreaterThan(0);
    expect(report.references.length).toBeGreaterThanOrEqual(3);

    // Verify all 5 stages occurred
    expect(stepsSeen).toContain("planning");
    expect(stepsSeen).toContain("searching");
    expect(stepsSeen).toContain("reading");
    expect(stepsSeen).toContain("reflecting");
    expect(stepsSeen).toContain("synthesizing");
  });

  it("test_breaks_down_complex_question_into_subqueries: planning step generates structured subqueries", async () => {
    const agent = new DeepResearchAgent({ reader });
    const question =
      "Analyze the Kestrel platform incident response procedures and webhook reliability architecture";
    const plan = await agent.plan(question);

    expect(plan.question).toBe(question);
    expect(plan.subqueries.length).toBeGreaterThanOrEqual(2);
    expect(plan.strategy).toBeDefined();
    expect(typeof plan.strategy).toBe("string");
  });

  it("test_invokes_tools_via_tool_registry: tools execute safely through ToolRegistry", async () => {
    const registry = createResearchToolRegistry(reader);
    expect(registry.has("corpus_search")).toBe(true);
    expect(registry.has("hosted_search")).toBe(true);
    expect(registry.has("fetch_document")).toBe(true);

    const result = await registry.execute({
      id: "call-1",
      name: "corpus_search",
      arguments: { query: "Platform service map", limit: 2 },
    });

    expect(result.isError).toBe(false);
    expect(Array.isArray(result.result)).toBe(true);
    const hits = result.result as TypesModule.SearchResult[];
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.id).toBe("KES-DOC-001");
  });

  it("test_searches_cached_corpus_with_shared_retrieval: corpus search returns relevant Kestrel documents", async () => {
    const searchTool = createCorpusSearchTool(reader);
    const hits = await searchTool.execute({
      query: "Relay webhook delivery contract",
      limit: 3,
    });

    expect(hits.length).toBeGreaterThan(0);
    const hasRelayDoc = hits.some(
      (h) => h.id === "KES-DOC-005" || h.id === "KES-DOC-001",
    );
    expect(hasRelayDoc).toBe(true);
    expect(hits[0]?.source).toBe("corpus");
  });

  it("test_tools_show_a_reader_only_their_own_documents: search and fetch apply the access rule of Project C", async () => {
    const engineer = { ...reader, accessGroups: ["engineering"] };
    const registry = createResearchToolRegistry(engineer);
    const call = (name: string, args: Record<string, unknown>) =>
      registry.execute({ id: "call-acl", name, arguments: args });

    // The best matches are Commerce, finance and security documents. None of them is listed.
    const found = await call("corpus_search", {
      query: "Commerce finance settlement reconciliation",
      limit: 10,
    });
    const ids = (found.result as TypesModule.SearchResult[]).map((h) => h.id);
    expect(ids.length).toBeGreaterThan(0);
    const allowed = toolsModule
      .loadFullDocuments()
      .filter(
        (d) =>
          d.tenant_id === "kestrel-platform" &&
          d.access_groups.includes("engineering"),
      )
      .map((d) => d.id);
    for (const id of ids) expect(allowed).toContain(id);

    // Another tenant, another group: the same answer as for a document that does not exist.
    for (const docId of ["KES-DOC-032", "KES-DOC-011"]) {
      const denied = await call("fetch_document", { docId });
      expect(denied.isError).toBe(true);
      expect(denied.error).toContain("not found");
    }
    expect(
      (await call("fetch_document", { docId: "KES-DOC-001" })).isError,
    ).toBe(false);

    // The quarantined document stays out, also for a reader who has its group.
    const quarantined = await createResearchToolRegistry(reader).execute({
      id: "call-quarantine",
      name: "fetch_document",
      arguments: { docId: "KES-DOC-025" },
    });
    expect(quarantined.isError).toBe(true);

    // A report that cites a document this reader could not read is rejected.
    const agent = new DeepResearchAgent({ reader: engineer });
    const deletion = RECORDED_TOPICS.find((t) =>
      t.report.sourcesUsed.includes("KES-DOC-011"),
    );
    await expect(agent.run(deletion?.plan.question ?? "")).rejects.toThrow(
      /Citation verification failed/,
    );
  });

  it("test_compares_hosted_and_corpus_search: compares provider hosted search with corpus search", async () => {
    const agent = new DeepResearchAgent({ reader });
    const query = "platform incident response protocols";
    const comparison = await agent.compareSearch(query);

    expect(comparison.corpusResults.length).toBeGreaterThan(0);
    expect(comparison.hostedResults.length).toBeGreaterThan(0);
    expect(comparison.corpusResults[0]?.source).toBe("corpus");
    expect(comparison.hostedResults[0]?.source).toBe("hosted");
    expect(comparison.hostedResults[0]?.id).toMatch(/^WEB-/);
  });

  it("test_reflection_identifies_gaps_and_triggers_followup: reflection triggers follow-up subqueries when evidence is incomplete", async () => {
    const provider = new RecordedResearchProvider();
    const agent = new DeepResearchAgent({ reader, provider });
    const question =
      "Analyze the Kestrel platform incident response procedures and webhook reliability architecture";
    const plan = await agent.plan(question);

    // Initial evidence without KES-DOC-005
    const partialEvidence: TypesModule.EvidenceItem[] = [
      {
        docId: "KES-DOC-001",
        title: "Platform service map",
        snippet: "Relay delivers webhooks...",
        query: "Platform service map",
      },
      {
        docId: "KES-DOC-002",
        title: "On-call handoff and incident roles",
        snippet: "Support posts severity-one updates...",
        query: "Incident commander roles",
      },
    ];

    const reflection1 = await agent.reflect(question, plan, partialEvidence);
    expect(reflection1.isComplete).toBe(false);
    expect(reflection1.gaps.length).toBeGreaterThan(0);
    expect(reflection1.followUpQueries).toContain(
      "Relay webhook delivery contract and retry policy",
    );

    // Now include KES-DOC-005
    const fullEvidence: TypesModule.EvidenceItem[] = [
      ...partialEvidence,
      {
        docId: "KES-DOC-005",
        title: "Relay webhook delivery contract",
        snippet: "Relay delivers webhooks with retry policy...",
        query: "Relay webhook delivery contract",
      },
    ];

    const reflection2 = await agent.reflect(question, plan, fullEvidence);
    expect(reflection2.isComplete).toBe(true);
    expect(reflection2.gaps.length).toBe(0);
  });

  it("test_synthesizes_report_with_valid_citations: report contains valid markdown citations", async () => {
    const agent = new DeepResearchAgent({ reader });
    const question =
      "Analyze the Kestrel platform incident response procedures and webhook reliability architecture";
    const report = await agent.run(question);

    expect(report.rawMarkdown).toContain("[KES-DOC-001]");
    expect(report.rawMarkdown).toContain("[KES-DOC-002]");
    expect(report.rawMarkdown).toContain("[KES-DOC-005]");
    expect(report.sourcesUsed).toContain("KES-DOC-001");
    expect(report.sourcesUsed).toContain("KES-DOC-002");
    expect(report.sourcesUsed).toContain("KES-DOC-005");
  });

  it("test_citation_verification_detects_hallucinations: flags doc IDs not present in evidence", () => {
    const agent = new DeepResearchAgent({ reader });
    const evidence: TypesModule.EvidenceItem[] = [
      {
        docId: "KES-DOC-001",
        title: "Platform service map",
        snippet: "...",
        query: "...",
      },
    ];

    const cleanReport: TypesModule.ResearchReport = {
      question: "Test question",
      title: "Test Report",
      summary: "Summary",
      sections: [
        {
          title: "Section 1",
          content: "Valid claim [KES-DOC-001].",
          citations: ["KES-DOC-001"],
        },
      ],
      references: [{ docId: "KES-DOC-001", title: "Platform service map" }],
      sourcesUsed: ["KES-DOC-001"],
      rawMarkdown: "Valid claim [KES-DOC-001].",
    };

    const cleanCheck = agent.verifyCitations(cleanReport, evidence);
    expect(cleanCheck.valid).toBe(true);
    expect(cleanCheck.hallucinatedDocIds).toHaveLength(0);

    const hallucinatedReport: TypesModule.ResearchReport = {
      ...cleanReport,
      sections: [
        {
          title: "Section 2",
          content: "Invented claim [KES-DOC-999].",
          citations: ["KES-DOC-999"],
        },
      ],
      rawMarkdown: "Invented claim [KES-DOC-999].",
    };

    const badCheck = agent.verifyCitations(hallucinatedReport, evidence);
    expect(badCheck.valid).toBe(false);
    expect(badCheck.hallucinatedDocIds).toContain("KES-DOC-999");
  });

  it("test_citation_quotes_are_verbatim_substrings: every recorded report quote appears in its cited source, and fabricated quotes are caught", async () => {
    const { loadFullDocuments } = toolsModule;
    const bodyById = new Map(
      loadFullDocuments().map((d) => [d.id, d.body ?? ""]),
    );

    // 1. Every quote in every recorded report must be a verbatim substring.
    for (const topic of RECORDED_TOPICS) {
      for (const ref of topic.report.references) {
        if (!ref.quote) continue;
        const body = bodyById.get(ref.docId);
        expect(body, `missing source doc ${ref.docId}`).toBeDefined();
        expect(
          (body ?? "").includes(ref.quote),
          `quote for ${ref.docId} is not verbatim: "${ref.quote}"`,
        ).toBe(true);
      }
    }

    // 2. The verifier must reject a fabricated quote even when the doc ID is real.
    const agent = new DeepResearchAgent({ reader });
    const evidence: TypesModule.EvidenceItem[] = [
      {
        docId: "KES-DOC-001",
        title: "Platform service map",
        snippet: "...",
        query: "...",
      },
    ];
    const fabricated: TypesModule.ResearchReport = {
      question: "Q",
      title: "T",
      summary: "S",
      sections: [
        {
          title: "s",
          content: "claim [KES-DOC-001].",
          citations: ["KES-DOC-001"],
        },
      ],
      references: [
        {
          docId: "KES-DOC-001",
          title: "Platform service map",
          quote: "Relay guarantees exactly-once delivery with zero retries.",
        },
      ],
      sourcesUsed: ["KES-DOC-001"],
      rawMarkdown: "claim [KES-DOC-001].",
    };
    const check = agent.verifyCitations(fabricated, evidence);
    expect(check.valid).toBe(false);
    expect(check.unverifiedQuotes).toContain("KES-DOC-001");
  });

  it("test_gold_answers_never_leak_into_prompts: serialized requests checked against the real gold questions file", async () => {
    // Read the actual held-out fixture, not a hard-coded sentinel string:
    // otherwise this test would pass even if the fixture were empty.
    const goldPath = new URL(
      "../../../../shared/kestrel/full/questions.jsonl",
      import.meta.url,
    );
    const goldRows = readFileSync(goldPath, "utf-8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map(
        (line) =>
          JSON.parse(line) as { reference_answer?: string; split?: string },
      );
    const goldAnswers = goldRows
      .map((row) => row.reference_answer ?? "")
      .filter((answer) => answer.length > 20);
    expect(goldAnswers.length).toBeGreaterThan(50);

    const provider = new RecordedResearchProvider();
    const agent = new DeepResearchAgent({ reader, provider });
    for (const topic of RECORDED_TOPICS) {
      await agent.run(topic.plan.question);
    }

    expect(provider.requests.length).toBeGreaterThan(0);
    const forbiddenKeys = new Set([
      "reference_answer",
      "referenceAnswer",
      "relevant_doc_ids",
      "relevantDocIds",
      "gold",
      "split",
    ]);
    const keysOf = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.flatMap(keysOf);
      if (value && typeof value === "object") {
        return Object.entries(value as Record<string, unknown>).flatMap(
          ([key, child]) => [key, ...keysOf(child)],
        );
      }
      return [];
    };

    for (const req of provider.requests) {
      const payloadStr = JSON.stringify(req.payload);
      for (const answer of goldAnswers) {
        expect(
          payloadStr.includes(answer),
          `gold answer leaked into a ${req.type} request: ${answer.slice(0, 60)}`,
        ).toBe(false);
      }
      for (const key of keysOf(req.payload)) {
        expect(
          forbiddenKeys.has(key),
          `forbidden field ${key} in ${req.type} request`,
        ).toBe(false);
      }
    }
  });

  it("test_offline_mode_runs_without_network_or_keys: runs entirely offline", async () => {
    const agent = new DeepResearchAgent({ reader });
    const question =
      "Compare document permission authorities between Atlas, Finch, and the primary database";
    const report = await agent.run(question);

    expect(report).toBeDefined();
    expect(report.sourcesUsed).toContain("KES-DOC-001");
    expect(report.sourcesUsed).toContain("KES-DOC-008");
  });

  it("MUTATION: an authored quote in a provider request is rejected by the verifier", async () => {
    const { authoredQuotes } = providerModule;
    const agent = new DeepResearchAgent({ reader });
    const question =
      "Analyze the Kestrel platform incident response procedures and webhook reliability architecture";
    const report = await agent.run(question);
    const evidence: TypesModule.EvidenceItem[] = report.sourcesUsed.map(
      (docId) => ({
        docId,
        title: docId,
        snippet: "...",
        query: "test",
      }),
    );
    const clean = agent.verifyCitations(report, evidence);
    expect(clean.valid).toBe(true);
    expect(clean.authoredTextInRequests).toBe(false);

    // Inject a real authored quote into a recorded request payload.
    const provider = agent.getProvider() as TypesModule.ResearchProvider;
    provider.requests.push({
      type: "reflect",
      payload: { question, quote: authoredQuotes()[0] },
      timestamp: new Date().toISOString(),
    });
    const mutated = agent.verifyCitations(report, evidence, provider.requests);
    expect(mutated.valid).toBe(false);
    expect(mutated.authoredTextInRequests).toBe(true);
  });

  it("a complete reflection ends the loop, also when it still suggests a query", async () => {
    const extra = "Relay webhook delivery contract history";
    let reflections = 0;
    class ChattyProvider extends RecordedResearchProvider {
      override async reflect(
        ...args: Parameters<TypesModule.ResearchProvider["reflect"]>
      ): Promise<TypesModule.ReflectionResult> {
        reflections += 1;
        const reflection = await super.reflect(...args);
        return reflection.isComplete
          ? { ...reflection, followUpQueries: [extra] }
          : reflection;
      }
    }
    const searched: string[] = [];
    const agent = new DeepResearchAgent({
      reader,
      provider: new ChattyProvider(),
      onStep: (event) => {
        if (event.step === "searching") searched.push(JSON.stringify(event));
      },
    });
    await agent.run(
      "Analyze the Kestrel platform incident response procedures and webhook reliability architecture",
    );
    expect(reflections).toBe(2);
    expect(searched.length).toBeGreaterThan(0);
    expect(searched.some((event) => event.includes(extra))).toBe(false);
  });

  // Live mode is the solution's own extra: a starter has no provider for it.
  const extras: Partial<typeof ProviderModule> = providerModule;
  const Live = extras.LiveResearchProvider;
  it.skipIf(!Live)(
    "live mode reads whole documents and may quote them",
    async () => {
      const quoted: string[] = [];
      // A scripted model in the place of the local one.
      const chat = async (
        messages: { content: string }[],
        options: { structuredOutput: { name: string } },
      ) => {
        const prompt = messages.at(-1)?.content ?? "";
        const kind = options.structuredOutput.name;
        if (kind === "plan")
          return {
            text: '{"subqueries":["Relay webhook delivery contract"],"strategy":"s"}',
          };
        if (kind === "reflect") return { text: '{"isComplete":true}' };
        quoted.push(
          ...authoredQuotes().filter((quote) => prompt.includes(quote)),
        );
        const docId = /\[(KES-DOC-\d+)\]/.exec(prompt)?.[1];
        const section = {
          title: "Delivery",
          content: quoted[0],
          citations: [docId],
        };
        return {
          text: JSON.stringify({
            title: "Report",
            summary: "s",
            sections: [section],
          }),
        };
      };
      if (!Live) return;
      const model = { chat } as unknown as ConstructorParameters<
        typeof Live
      >[0];
      const agent = new DeepResearchAgent({
        reader,
        provider: new Live(model),
      });
      const report = await agent.run("How does Relay deliver webhooks?");
      // The sentences that the recorded reports quote stand past the first 300 characters.
      expect(quoted.length).toBeGreaterThan(0);
      expect(report.sections[0]?.content).toBe(quoted[0]);
    },
  );

  it("MUTATION: hosted search fails closed for an unrecorded query", async () => {
    const registry = createResearchToolRegistry(reader);
    const result = await registry.execute({
      id: "call-hosted-mutation",
      name: "hosted_search",
      arguments: { query: "a query that was never recorded" },
    });
    expect(result.isError).toBe(false);
    expect(result.result).toEqual([]);
  });

  it("test_handles_tool_errors_gracefully: tool errors are safely caught and reported", async () => {
    const registry = createResearchToolRegistry(reader);

    // 1. Unknown tool
    const unknownRes = await registry.execute({
      id: "call-err-1",
      name: "unknown_tool",
      arguments: {},
    });
    expect(unknownRes.isError).toBe(true);
    expect(unknownRes.error).toContain('Tool "unknown_tool" not found');

    // 2. Missing required parameters
    const missingParamRes = await registry.execute({
      id: "call-err-2",
      name: "corpus_search",
      arguments: {},
    });
    expect(missingParamRes.isError).toBe(true);
    expect(missingParamRes.error).toContain(
      'Missing required parameter: "query"',
    );

    // 3. Document not found
    const notFoundRes = await registry.execute({
      id: "call-err-3",
      name: "fetch_document",
      arguments: { docId: "NON-EXISTENT-DOC" },
    });
    expect(notFoundRes.isError).toBe(true);
    expect(notFoundRes.error).toContain("not found");
  });
});
