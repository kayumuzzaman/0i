/**
 * Lore Capstone v1 = v0 + access-filtered retrieval and citations.
 *
 * The v0 HTTP service, credentials, SSE buffer and provider seam are inherited, not copied.
 * This version adds documents, the shared deny-by-default access filter, and citation events.
 */
import {
  applyAccessFilter,
  type ScoredId,
} from "../../shared/retrieval/index.ts";
import {
  type AppOptions,
  type ChatContext,
  type ChatContextInput,
  createApp as createV0App,
  createService as createV0Service,
  jsonBody,
  type LoreService,
  requireScope,
  type ServiceOptions,
} from "../v0/index.ts";

export * from "../v0/index.ts";

export const VERSION = "v1" as const;
export const V1_CAPABILITIES = [
  "rag.access-filtered",
  "rag.citations",
] as const;

export interface KnowledgeDocument {
  id: string;
  tenantId: string;
  title: string;
  content: string;
  requiredGroup?: string;
  confidentiality: "public" | "internal" | "restricted";
}

export interface RetrievalResult {
  docId: string;
  title: string;
  snippet: string;
  score: number;
}

export interface GroundedCitation {
  marker: string;
  docId: string;
  title: string;
}

export interface GroundedAnswer {
  answer: string;
  citations: GroundedCitation[];
}

/** Letters of every language: a plain \w is ASCII only here, and would split "café". */
const wordsOf = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];

export class LoreKnowledgeRetriever {
  /**
   * By tenant and id, so that posting a document again replaces it. A second copy would keep
   * an old public version searchable after you restrict the document.
   */
  private readonly docs = new Map<string, KnowledgeDocument>();

  addDocument(doc: KnowledgeDocument): void {
    this.docs.set(JSON.stringify([doc.tenantId, doc.id]), { ...doc });
  }

  all(): readonly KnowledgeDocument[] {
    return [...this.docs.values()];
  }

  retrieve(
    query: string,
    tenantId: string,
    userGroups: string[],
    topK = 3,
  ): RetrievalResult[] {
    const qWords = wordsOf(query);
    const candidates: ScoredId[] = [];
    for (const doc of this.docs.values()) {
      if (doc.tenantId !== tenantId) continue;
      // A restricted document with no named group is a misconfiguration: fail closed.
      if (doc.confidentiality === "restricted" && !doc.requiredGroup) continue;
      const dWords = wordsOf(doc.content);
      const matches = qWords.filter((w) => dWords.includes(w)).length;
      if (matches === 0) continue;
      candidates.push({
        id: doc.id,
        score: matches / Math.max(1, qWords.length),
        tenantId,
        accessGroups: doc.requiredGroup ? [doc.requiredGroup] : ["tenant"],
      });
    }
    // Best first; a stable sort keeps the order the documents were added on a tie.
    candidates.sort((a, b) => b.score - a.score);
    const allowed = applyAccessFilter(candidates, [...userGroups, "tenant"], {
      tenantId,
    });
    return allowed.slice(0, topK).flatMap((candidate) => {
      const doc = this.docs.get(JSON.stringify([tenantId, candidate.id]));
      if (!doc) return [];
      return [
        {
          docId: doc.id,
          title: doc.title,
          snippet: doc.content.slice(0, 150),
          score: candidate.score,
        },
      ];
    });
  }

  synthesizeWithCitations(retrieved: RetrievalResult[]): GroundedAnswer {
    if (retrieved.length === 0) {
      return {
        answer: "No authorised documentation matched the query.",
        citations: [],
      };
    }
    return {
      answer: retrieved.map((r, i) => `${r.snippet} [^${i + 1}]`).join("\n"),
      citations: retrieved.map((r, i) => ({
        marker: `[^${i + 1}]`,
        docId: r.docId,
        title: r.title,
      })),
    };
  }
}

export const retrieverOf = (service: LoreService): LoreKnowledgeRetriever =>
  service.state.retriever as LoreKnowledgeRetriever;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV0Service(options);
  service.capabilities.push(...V1_CAPABILITIES);
  service.scopes.push("docs:write");
  service.state.retriever = new LoreKnowledgeRetriever();
  service.chatContext = async (
    input: ChatContextInput,
  ): Promise<ChatContext> => {
    const results = retrieverOf(service).retrieve(
      input.prompt,
      input.tenantId,
      input.session.accessGroups,
    );
    const grounded = retrieverOf(service).synthesizeWithCitations(results);
    return {
      context: results.length ? grounded.answer : undefined,
      citations: grounded.citations,
    };
  };
  return service;
}

export function createApp(options: AppOptions): ReturnType<typeof createV0App> {
  const service = options.service;
  return createV0App({
    service,
    extend(app, svc) {
      app.post("/documents", requireScope(svc, "docs:write"), async (c) => {
        const session = c.get("session");
        const doc = (await jsonBody<KnowledgeDocument>(c)) as KnowledgeDocument;
        if (!doc.id || !doc.tenantId || !doc.content) {
          return c.json(
            { error: "id, tenantId and content are required" },
            400,
          );
        }
        try {
          svc.assertTenant(session, doc.tenantId);
        } catch (error) {
          return c.json({ error: (error as Error).message }, 403);
        }
        retrieverOf(svc).addDocument(doc);
        return c.json({ stored: doc.id, tenantId: doc.tenantId }, 201);
      });
      app.get("/documents", requireScope(svc, "docs:write"), (c) => {
        const session = c.get("session");
        const tenantId = c.req.query("tenantId") ?? session.tenantId;
        if (tenantId !== session.tenantId) {
          return c.json({ error: "Cross-tenant access denied" }, 403);
        }
        return c.json({
          documents: retrieverOf(svc)
            .all()
            .filter((d) => d.tenantId === tenantId)
            .map((d) => ({
              id: d.id,
              title: d.title,
              requiredGroup: d.requiredGroup ?? null,
            })),
        });
      });
      options.extend?.(app, svc);
    },
  });
}
