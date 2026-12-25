/**
 * Research Tools implementation for Project D: Deep Research Agent.
 *
 * Implements search across the cached Kestrel document corpus using
 * `shared/retrieval` and compares against provider hosted search, wrapped in
 * safe `ToolDefinition`s using `shared/agents`.
 */

import { readFileSync } from "node:fs";
import {
  type ToolDefinition,
  ToolRegistry,
} from "../../../shared/agents/index.ts";
import {
  accessPredicate,
  buildCorpusIndex,
  embed,
  type RetrievalUser,
  searchIndex,
} from "../../../shared/retrieval/index.ts";
import type { SearchResult } from "./types.ts";

export interface KestrelFullDoc {
  id: string;
  title: string;
  body: string;
  tenant_id: string;
  access_groups: string[];
  default_retrievable: boolean;
}

const DOCUMENTS_JSONL = new URL(
  "../../../../shared/kestrel/full/documents.jsonl",
  import.meta.url,
);

let cachedFullDocs: KestrelFullDoc[] | undefined;

export function loadFullDocuments(): KestrelFullDoc[] {
  if (cachedFullDocs !== undefined) return cachedFullDocs;
  const raw = readFileSync(DOCUMENTS_JSONL, "utf8");
  const docs: KestrelFullDoc[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    try {
      docs.push(JSON.parse(trimmed) as KestrelFullDoc);
    } catch {
      // ignore comment/malformed
    }
  }
  cachedFullDocs = docs;
  return docs;
}

/**
 * The documents this reader may read, by Project C's rule: retrievable, same tenant and
 * at least one shared access group. Filter before the scoring, so that a denied document
 * is never scored, listed or fetched.
 */
function readableDocuments(reader: RetrievalUser): KestrelFullDoc[] {
  const mayRead = accessPredicate(reader);
  return loadFullDocuments().filter(
    (doc) =>
      doc.default_retrievable &&
      mayRead({ tenantId: doc.tenant_id, accessGroups: doc.access_groups }),
  );
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "he",
  "in",
  "is",
  "it",
  "its",
  "of",
  "on",
  "or",
  "that",
  "the",
  "to",
  "was",
  "were",
  "with",
]);

/**
 * Searches the cached Kestrel corpus using semantic retrieval from `shared/retrieval`
 * and keyword relevance across the documents that the reader may read.
 */
export function createCorpusSearchTool(
  reader: RetrievalUser,
): ToolDefinition<{ query: string; limit?: number }, SearchResult[]> {
  const docs = readableDocuments(reader);
  const index = buildCorpusIndex();

  return {
    name: "corpus_search",
    description:
      "Search the internal document corpus using semantic vector similarity and keyword relevance.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query describing what information is needed.",
        },
        limit: {
          type: "number",
          description: "Maximum number of search results to return (1-10).",
        },
      },
      required: ["query"],
    },
    execute: async ({ query, limit = 5 }): Promise<SearchResult[]> => {
      if (!query || typeof query !== "string") {
        throw new TypeError('Parameter "query" must be a non-empty string');
      }
      const k = Math.max(1, Math.min(10, Math.floor(limit)));

      // 1. Vector similarity search via shared/retrieval
      const queryVec = embed(query);
      const vectorHits = searchIndex(
        index,
        queryVec,
        15,
        accessPredicate(reader),
      );

      // 2. Keyword relevance scoring across title and full body
      const terms = query
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length > 1 && !STOP_WORDS.has(t));

      const scoredDocs = docs.map((doc) => {
        const vHit = vectorHits.find((h) => h.id === doc.id);
        const vScore = vHit ? Math.max(0, vHit.score) : 0;

        let kwScore = 0;
        const lowerTitle = doc.title.toLowerCase();
        const lowerBody = (doc.body || "").toLowerCase();
        for (const term of terms) {
          if (lowerTitle.includes(term)) kwScore += 6.0;
          if (lowerBody.includes(term)) kwScore += 2.0;
          if (doc.id.toLowerCase() === term) kwScore += 10.0;
        }

        const totalScore = vScore * 3.0 + kwScore;
        return { doc, score: totalScore };
      });

      scoredDocs.sort((a, b) => b.score - a.score);
      const topHits = scoredDocs.slice(0, k);

      return topHits.map(({ doc, score }) => {
        const cleanBody = (doc.body || "")
          .replace(/^#+ [^\n]+\n+/g, "")
          .replace(/> [^\n]+\n+/g, "")
          .trim();
        const snippet = cleanBody.slice(0, 300);

        return {
          id: doc.id,
          title: doc.title,
          snippet: snippet.length >= 300 ? `${snippet}...` : snippet,
          score: Math.round(score * 100) / 100,
          source: "corpus",
        };
      });
    },
  };
}

/**
 * Hosted search as a RECORDED FIXTURE, not a live API and not a rewrite of the
 * local corpus. Each recorded response is keyed by the exact query; an
 * unrecorded query returns no results (fail closed) so the tool can never
 * invent a citation. Swap this tool for a provider `web_search` integration
 * behind the same ToolDefinition when real credentials are available.
 */
export const HOSTED_SEARCH_FIXTURE: Readonly<Record<string, SearchResult[]>> = {
  "Platform service map and service ownership": [
    {
      id: "WEB-001",
      title: "[Web] Public guide to service ownership patterns",
      snippet:
        "Generic industry guidance on mapping service ownership and ingress responsibilities.",
      score: 0.71,
      source: "hosted",
    },
  ],
  "Incident commander closing criteria and update cadence": [
    {
      id: "WEB-002",
      title: "[Web] Public incident response playbook",
      snippet: "Generic advice on update cadence and closure criteria.",
      score: 0.68,
      source: "hosted",
    },
  ],
  "Relay webhook delivery contract and retry policy": [
    {
      id: "WEB-003",
      title: "[Web] Public webhook retry patterns",
      snippet:
        "Generic discussion of exponential backoff and dead-letter queues.",
      score: 0.73,
      source: "hosted",
    },
  ],
  "Platform retrieval authorization rules": [
    {
      id: "WEB-004",
      title: "[Web] Public guide to pre-filtering access control",
      snippet: "Generic patterns for tenant and group based access filtering.",
      score: 0.7,
      source: "hosted",
    },
  ],
  "Platform deletion cascade policy": [
    {
      id: "WEB-005",
      title: "[Web] Public data deletion guidance",
      snippet: "Generic guidance on tombstones and deletion ledgers.",
      score: 0.66,
      source: "hosted",
    },
  ],
  "Platform data policy and residency": [
    {
      id: "WEB-006",
      title: "[Web] Public data residency overview",
      snippet: "Generic discussion of regional routing and retention modes.",
      score: 0.64,
      source: "hosted",
    },
  ],
  "platform incident response protocols": [
    {
      id: "WEB-007",
      title: "[Web] Public incident response overview",
      snippet:
        "Generic industry overview of incident response protocols and escalation.",
      score: 0.7,
      source: "hosted",
    },
  ],
};

export function createHostedSearchTool(): ToolDefinition<
  { query: string; limit?: number },
  SearchResult[]
> {
  return {
    name: "hosted_search",
    description:
      "Recorded hosted-search fixture keyed by query. No network call; no result for an unrecorded query.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Exact recorded search query." },
        limit: { type: "number", description: "Maximum results to retrieve." },
      },
      required: ["query"],
    },
    execute: async ({ query, limit = 5 }): Promise<SearchResult[]> => {
      const k = Math.max(1, Math.min(10, Math.floor(limit)));
      return (HOSTED_SEARCH_FIXTURE[query] ?? []).slice(0, k);
    },
  };
}

/**
 * Fetches the full text and metadata for a specific document from the corpus. A document
 * that the reader may not read is "not found", so the answer does not reveal that it exists.
 */
export function createFetchDocumentTool(reader: RetrievalUser): ToolDefinition<
  { docId: string },
  {
    id: string;
    title: string;
    text: string;
    tenantId: string;
    accessGroups: string[];
  }
> {
  const docs = readableDocuments(reader);

  return {
    name: "fetch_document",
    description:
      "Fetch the complete full-text body and metadata of a document by its document ID.",
    parameters: {
      type: "object",
      properties: {
        docId: {
          type: "string",
          description: "The unique document ID (e.g. KES-DOC-001).",
        },
      },
      required: ["docId"],
    },
    execute: async ({ docId }) => {
      const doc = docs.find((d) => d.id === docId);
      if (!doc) {
        throw new Error(`Document with ID "${docId}" not found in corpus`);
      }
      return {
        id: doc.id,
        title: doc.title,
        text: doc.body,
        tenantId: doc.tenant_id,
        accessGroups: doc.access_groups,
      };
    },
  };
}

/**
 * Creates and registers all research tools in a ToolRegistry from `shared/agents`. The
 * reader comes from the login, never from the model's tool arguments.
 */
export function createResearchToolRegistry(
  reader: RetrievalUser,
): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(createCorpusSearchTool(reader));
  registry.register(createHostedSearchTool());
  registry.register(createFetchDocumentTool(reader));
  return registry;
}
