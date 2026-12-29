/**
 * Provider seam for Project D: Deep Research Agent.
 *
 * All reasoning is a RECORDED FIXTURE keyed by the exact question. There is no
 * keyword matching and no network call. Every request is recorded so the
 * acceptance tests can prove that neither gold answers nor authored quotes
 * ever enter a model input. The seam refuses to return a fixture if an
 * unrecorded request would carry authored report text.
 *
 * EXAMPLE CONTENT: the plans, reflections and reports are authored for study;
 * every `quote` is a verbatim substring of its cited Kestrel document and the
 * verifier in `agent.ts` enforces that.
 */

import {
  type LiveProvider,
  liveProvider,
  parseJsonReply,
} from "../../../shared/live/index.ts";
import type {
  EvidenceItem,
  ProviderRequest,
  ReflectionResult,
  ResearchPlan,
  ResearchProvider,
  ResearchReport,
} from "./types.ts";

export interface RecordedTopic {
  question: string;
  plan: ResearchPlan;
  firstReflection: ReflectionResult;
  finalReflection: ReflectionResult;
  requiredDocId: string;
  report: Omit<ResearchReport, "rawMarkdown">;
}

export const RECORDED_TOPICS: RecordedTopic[] = [
  {
    question:
      "Analyze the Kestrel platform incident response procedures and webhook reliability architecture",
    plan: {
      question:
        "Analyze the Kestrel platform incident response procedures and webhook reliability architecture",
      subqueries: [
        "Platform service map and service ownership",
        "Incident commander closing criteria and update cadence",
      ],
      strategy:
        "Map core service responsibilities across Atlas, Relay, and Finch, evaluate incident severity protocols, and inspect webhook delivery contracts.",
    },
    firstReflection: {
      isComplete: false,
      gaps: [
        "Missing specific retry intervals and delivery queue draining guarantees for Relay webhooks",
      ],
      followUpQueries: ["Relay webhook delivery contract and retry policy"],
      critique:
        "Platform service topology and incident triage rules gathered, but webhook retry guarantees remain incomplete.",
    },
    finalReflection: {
      isComplete: true,
      gaps: [],
      followUpQueries: [],
      critique:
        "Comprehensive evidence collected covering service ownership, incident command lifecycle, and webhook retry contracts.",
    },
    requiredDocId: "KES-DOC-005",
    report: {
      question:
        "Analyze the Kestrel platform incident response procedures and webhook reliability architecture",
      title:
        "Kestrel Platform Architecture: Incident Response and Webhook Reliability",
      summary:
        "An investigation into Kestrel's platform service topology, incident management protocols, and webhook delivery guarantees.",
      sections: [
        {
          title: "Platform Service Boundaries and Architecture",
          content:
            "Kestrel's platform core comprises Atlas (handling API ingress), Relay (managing outbound webhooks), and Finch (building document indices) [KES-DOC-001]. The primary database serves as the ultimate authority for permissions, while search indices remain purely derived views.",
          citations: ["KES-DOC-001"],
        },
        {
          title: "Incident Commander Roles and Cadence",
          content:
            "During an active severity-one incident, support must broadcast updates every 15 minutes, regardless of new findings [KES-DOC-002]. Closure requires the owning service to pass health checks and affected queues to drain for two consecutive inspection intervals.",
          citations: ["KES-DOC-002"],
        },
        {
          title: "Webhook Delivery Reliability and Queue Draining",
          content:
            "Relay makes at most five delivery attempts over 24 hours before moving an event to the dead-letter queue, and deduplicates on tenant ID and event ID [KES-DOC-005]. During dependency disruptions, triage engineers must confirm queue health directly rather than inferring state from upstream API status.",
          citations: ["KES-DOC-005"],
        },
        {
          title: "Search Tool Methodology Comparison",
          content:
            "Corpus search accurately isolated internal architectural contracts with zero external data exposure. In contrast, hosted web search surface generic industry webhook patterns without capturing Kestrel-specific operational invariants.",
          citations: ["KES-DOC-001", "KES-DOC-005"],
        },
      ],
      references: [
        {
          docId: "KES-DOC-001",
          title: "Platform service map",
          quote:
            "Relay delivers webhooks; Atlas accepts API traffic and Finch builds the document index.",
        },
        {
          docId: "KES-DOC-002",
          title: "On-call handoff and incident roles",
          quote:
            "Support posts a severity-one incident update every 15 minutes, even when there is no new finding.",
        },
        {
          docId: "KES-DOC-005",
          title: "Relay webhook delivery contract",
          quote:
            "Relay makes at most five delivery attempts over 24 hours before moving an event to the dead-letter queue.",
        },
      ],
      sourcesUsed: ["KES-DOC-001", "KES-DOC-002", "KES-DOC-005"],
    },
  },
  {
    question:
      "Compare document permission authorities between Atlas, Finch, and the primary database",
    plan: {
      question:
        "Compare document permission authorities between Atlas, Finch, and the primary database",
      subqueries: [
        "Platform service map and database authority",
        "Platform retrieval authorization rules",
      ],
      strategy:
        "Trace document access enforcement points across ingress APIs, vector index retrieval, and database authorities.",
    },
    firstReflection: {
      isComplete: false,
      gaps: ["Need retrieval authorization contract details"],
      followUpQueries: ["Platform retrieval authorization"],
      critique: "Service map located; checking retrieval authorization layer.",
    },
    finalReflection: {
      isComplete: true,
      gaps: [],
      followUpQueries: [],
      critique:
        "Clear consensus that the database holds canonical permissions authority.",
    },
    requiredDocId: "KES-DOC-008",
    report: {
      question:
        "Compare document permission authorities between Atlas, Finch, and the primary database",
      title: "Document Permission Authority in Kestrel Architecture",
      summary:
        "Analysis of authorization boundaries across storage, indexing, and serving tiers.",
      sections: [
        {
          title: "The Authority Hierarchy",
          content:
            "The primary database is the sole authority for document permissions [KES-DOC-001]. The Finch index is merely a derived view and must never act as an independent permission decision point.",
          citations: ["KES-DOC-001"],
        },
        {
          title: "Retrieval-Time Access Filtering",
          content:
            "Platform retrieval enforces pre-scoring access filters at query time to ensure unauthorized documents are never scored or transferred into language model contexts [KES-DOC-008].",
          citations: ["KES-DOC-008"],
        },
      ],
      references: [
        {
          docId: "KES-DOC-001",
          title: "Platform service map",
          quote:
            "The primary database is the authority for document permissions, not the search index.",
        },
        {
          docId: "KES-DOC-008",
          title: "Platform retrieval authorization",
          quote:
            "A reader must have the same tenant ID and at least one matching access group; missing identity or empty document groups deny access.",
        },
      ],
      sourcesUsed: ["KES-DOC-001", "KES-DOC-008"],
    },
  },
  {
    question:
      "Evaluate tenant isolation and data deletion policies across Kestrel",
    plan: {
      question:
        "Evaluate tenant isolation and data deletion policies across Kestrel",
      subqueries: [
        "Platform deletion cascade policy",
        "Platform data policy and residency",
      ],
      strategy: "Examine tenant boundaries and deletion cascades.",
    },
    firstReflection: {
      isComplete: true,
      gaps: [],
      followUpQueries: [],
      critique:
        "Policies gathered for tenant data residency and deletion cascades.",
    },
    finalReflection: {
      isComplete: true,
      gaps: [],
      followUpQueries: [],
      critique: "Sufficient evidence for deletion and residency compliance.",
    },
    requiredDocId: "KES-DOC-011",
    report: {
      question:
        "Evaluate tenant isolation and data deletion policies across Kestrel",
      title: "Tenant Isolation and Data Deletion Policies",
      summary:
        "Evaluation of multi-tenant isolation and automated deletion guarantees.",
      sections: [
        {
          title: "Deletion Cascade Requirements",
          content:
            "A tenant deletion must delete or tombstone the subject's primary records, vectors, answer caches, memory, traces, evaluation copies and training exports, and each registered store must acknowledge the deletion ledger entry [KES-DOC-011].",
          citations: ["KES-DOC-011"],
        },
        {
          title: "Data Residency and Provider Routing",
          content:
            "Platform uses local-only model endpoints by default, and any external-provider fallback must preserve the allowed region, retention mode and data-use permissions or fail closed [KES-DOC-012].",
          citations: ["KES-DOC-012"],
        },
      ],
      references: [
        {
          docId: "KES-DOC-011",
          title: "Platform deletion cascade",
          quote:
            "Delete or tombstone the subject's primary records, vectors, answer caches, memory, traces, evaluation copies and training exports.",
        },
        {
          docId: "KES-DOC-012",
          title: "Platform data policy and residency",
          quote:
            "Use local-only endpoints by default; external providers require an explicit tenant policy approval.",
        },
      ],
      sourcesUsed: ["KES-DOC-011", "KES-DOC-012"],
    },
  },
];

/** Every authored quote, used by the seam guard and the verifier. */
export function authoredQuotes(): string[] {
  return RECORDED_TOPICS.flatMap((topic) =>
    topic.report.references
      .map((ref) => ref.quote ?? "")
      .filter((quote) => quote.length > 0),
  );
}

/**
 * Fail closed if a request payload would carry authored report text.
 * A quote that stands in one of the `gathered` documents came from there.
 */
export function assertSafeRequestPayload(
  payload: Record<string, unknown>,
  gathered: readonly string[] = [],
): void {
  const serialized = JSON.stringify(payload);
  for (const quote of authoredQuotes()) {
    if (
      serialized.includes(quote) &&
      !gathered.some((source) => source.includes(quote))
    ) {
      throw new Error("Authored quote leaked into a provider request payload");
    }
  }
  const forbidden = new Set([
    "reference_answer",
    "referenceAnswer",
    "relevant_doc_ids",
    "relevantDocIds",
    "gold",
    "split",
    "quote",
    "rawMarkdown",
  ]);
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(
        value as Record<string, unknown>,
      )) {
        if (forbidden.has(key))
          throw new Error(`Forbidden field "${key}" in provider request`);
        walk(child);
      }
    }
  };
  walk(payload);
}

/** Deterministic offline provider replaying recorded research reasoning. */
export class RecordedResearchProvider implements ResearchProvider {
  public requests: ProviderRequest[] = [];

  private findTopic(question: string): RecordedTopic {
    const topic = RECORDED_TOPICS.find(
      (candidate) => candidate.question === question,
    );
    if (!topic) {
      throw new Error(
        `No recorded research topic found for question: "${question}"`,
      );
    }
    return topic;
  }

  private record(
    type: ProviderRequest["type"],
    payload: Record<string, unknown>,
  ): void {
    assertSafeRequestPayload(payload);
    this.requests.push({ type, payload, timestamp: new Date().toISOString() });
  }

  async plan(question: string): Promise<ResearchPlan> {
    const payload = { question };
    this.record("plan", payload);
    const topic = this.findTopic(question);
    return {
      question,
      subqueries: [...topic.plan.subqueries],
      strategy: topic.plan.strategy,
    };
  }

  async reflect(
    question: string,
    plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ReflectionResult> {
    this.record("reflect", {
      question,
      subqueries: plan.subqueries,
      evidenceCount: evidence.length,
      evidenceDocIds: evidence.map((item) => item.docId),
    });
    const topic = this.findTopic(question);
    const hasRequired = evidence.some(
      (item) => item.docId === topic.requiredDocId,
    );
    if (!hasRequired && topic.firstReflection.followUpQueries.length > 0) {
      return { ...topic.firstReflection };
    }
    return { ...topic.finalReflection };
  }

  async synthesize(
    question: string,
    plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ResearchReport> {
    this.record("synthesize", {
      question,
      planStrategy: plan.strategy,
      evidenceCount: evidence.length,
      evidenceDocIds: evidence.map((item) => item.docId),
    });
    const topic = this.findTopic(question);
    const base = topic.report;
    const lines: string[] = [
      `# ${base.title}`,
      "",
      `> **Research Question:** ${question}`,
      "",
      "## Executive Summary",
      base.summary,
      "",
    ];
    for (const section of base.sections) {
      lines.push(`## ${section.title}`, section.content, "");
    }
    lines.push("## References", "");
    for (const ref of base.references) {
      lines.push(
        `- **[${ref.docId}]** *${ref.title}*${ref.quote ? ` — "${ref.quote}"` : ""}`,
      );
    }
    return { ...base, question, rawMarkdown: lines.join("\n") };
  }
}

// ---------------------------------------------------------------------------
// Live mode (LIVE=1): a local model plans, reflects and writes the report.
// ---------------------------------------------------------------------------

const STRINGS = { type: "array", items: { type: "string" } };

export const PLAN_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["subqueries", "strategy"],
  properties: { subqueries: STRINGS, strategy: { type: "string" } },
};
export const REFLECT_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["isComplete", "gaps", "followUpQueries", "critique"],
  properties: {
    isComplete: { type: "boolean" },
    gaps: STRINGS,
    followUpQueries: STRINGS,
    critique: { type: "string" },
  },
};
export const REPORT_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["title", "summary", "sections"],
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    sections: {
      type: "array",
      items: {
        type: "object",
        required: ["title", "content", "citations"],
        properties: {
          title: { type: "string" },
          content: { type: "string" },
          citations: STRINGS,
        },
      },
    },
  },
};

function evidenceText(evidence: readonly EvidenceItem[]): string {
  return evidence
    .map((e) => `[${e.docId}] ${e.title}: ${e.text ?? e.snippet}`)
    .join("\n");
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

/**
 * The research provider over a local model (`LIVE=1`, `shared/live`). Each step asks
 * for JSON with a schema and parses it; a reply that does not parse throws, naming
 * the step. The report's references are built from the evidence the agent gathered,
 * never from the model's say-so, and carry no quote, so `verifyCitations` still
 * catches a cited id that was never gathered.
 */
export class LiveResearchProvider implements ResearchProvider {
  public requests: ProviderRequest[] = [];
  constructor(private readonly live: LiveProvider) {}

  private async ask(
    type: ProviderRequest["type"],
    system: string,
    prompt: string,
    schema: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    this.requests.push({
      type,
      payload: { prompt },
      timestamp: new Date().toISOString(),
    });
    const result = await this.live.chat(
      [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      { structuredOutput: { name: type, schema } },
    );
    const data = parseJsonReply(result.text);
    if (typeof data !== "object" || data === null || Array.isArray(data))
      throw new Error(`the live model's ${type} answer is not a JSON object`);
    return data as Record<string, unknown>;
  }

  async plan(question: string): Promise<ResearchPlan> {
    const data = await this.ask(
      "plan",
      "You plan research. Split the question into two to four search queries.",
      question,
      PLAN_SCHEMA,
    );
    const subqueries = strings(data.subqueries).slice(0, 4);
    return {
      question,
      subqueries: subqueries.length ? subqueries : [question],
      strategy: String(data.strategy ?? ""),
    };
  }

  async reflect(
    question: string,
    _plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ReflectionResult> {
    const data = await this.ask(
      "reflect",
      "You check research for gaps. Say whether the evidence answers the question; if not, give up to two follow-up search queries.",
      `Question: ${question}\n\nEvidence:\n${evidenceText(evidence)}`,
      REFLECT_SCHEMA,
    );
    return {
      isComplete: Boolean(data.isComplete),
      gaps: strings(data.gaps),
      followUpQueries: strings(data.followUpQueries).slice(0, 2),
      critique: String(data.critique ?? ""),
    };
  }

  async synthesize(
    question: string,
    _plan: ResearchPlan,
    evidence: EvidenceItem[],
  ): Promise<ResearchReport> {
    const data = await this.ask(
      "synthesize",
      "You write a short research report from the evidence only. Cite evidence by its id in square brackets, such as KES-DOC-001.",
      `Question: ${question}\n\nEvidence:\n${evidenceText(evidence)}`,
      REPORT_SCHEMA,
    );
    const sections = (Array.isArray(data.sections) ? data.sections : [])
      .filter(
        (s): s is Record<string, unknown> =>
          typeof s === "object" && s !== null,
      )
      .map((s) => ({
        title: String(s.title ?? ""),
        content: String(s.content ?? ""),
        citations: strings(s.citations),
      }));
    const cited = [...new Set(sections.flatMap((s) => s.citations))].sort();
    const titles = new Map(evidence.map((e) => [e.docId, e.title]));
    const references = cited.map((docId) => ({
      docId,
      title: titles.get(docId) ?? "(not gathered)",
    }));
    const title = String(data.title ?? question);
    const summary = String(data.summary ?? "");
    const lines = [
      `# ${title}`,
      "",
      `> **Research Question:** ${question}`,
      "",
      "## Executive Summary",
      summary,
      "",
      ...sections.flatMap((s) => [`## ${s.title}`, s.content, ""]),
      "## References",
      "",
      ...references.map((r) => `- **[${r.docId}]** *${r.title}*`),
    ];
    return {
      question,
      title,
      summary,
      sections,
      references,
      sourcesUsed: cited.filter((d) => titles.has(d)),
      rawMarkdown: lines.join("\n"),
    } as ResearchReport;
  }
}

/** Offline: the recorded provider. With `LIVE=1`: a local model (`shared/live`). */
export function researchProviderFromEnv(): ResearchProvider {
  const live = liveProvider();
  return live ? new LiveResearchProvider(live) : new RecordedResearchProvider();
}
