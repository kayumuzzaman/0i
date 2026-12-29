/**
 * Research Tools implementation for Project D: Deep Research Agent (starter).
 *
 * Follow the steps to implement search across the cached Kestrel corpus using
 * `shared/retrieval` and wrap tools in `shared/agents` contracts.
 */

import { readFileSync } from "node:fs";
import {
  type ToolDefinition,
  ToolRegistry,
} from "../../../shared/agents/index.ts";
import type { RetrievalUser } from "../../../shared/retrieval/index.ts";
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

/** All 40 full documents. Given: filter them by the reader before you use them. */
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
 * Step 2: Implement internal corpus search using `shared/retrieval`. Score only the
 * documents that the reader may read (Project C's rule; see `accessPredicate`).
 */
export function createCorpusSearchTool(
  _reader: RetrievalUser,
): ToolDefinition<{ query: string; limit?: number }, SearchResult[]> {
  return {
    name: "corpus_search",
    description: "Search internal document corpus.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "number" },
      },
      required: ["query"],
    },
    execute: async () => {
      throw new Error("Not implemented: Step 2: Implement corpus_search tool");
    },
  };
}

/** Recorded web-shaped results, keyed by the exact query. Given. */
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

/**
 * Step 3: Implement the hosted search tool over HOSTED_SEARCH_FIXTURE. An
 * unrecorded query returns no results.
 */
export function createHostedSearchTool(): ToolDefinition<
  { query: string; limit?: number },
  SearchResult[]
> {
  return {
    name: "hosted_search",
    description: "Provider hosted web search.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "number" },
      },
      required: ["query"],
    },
    execute: async () => {
      throw new Error("Not implemented: Step 3: Implement hosted_search tool");
    },
  };
}

/**
 * Step 4: Implement document fetch tool. A document that the reader may not read is
 * "not found", like one that does not exist.
 */
export function createFetchDocumentTool(_reader: RetrievalUser): ToolDefinition<
  { docId: string },
  {
    id: string;
    title: string;
    text: string;
    tenantId: string;
    accessGroups: string[];
  }
> {
  return {
    name: "fetch_document",
    description: "Fetch document text by ID.",
    parameters: {
      type: "object",
      properties: {
        docId: { type: "string" },
      },
      required: ["docId"],
    },
    execute: async () => {
      throw new Error("Not implemented: Step 4: Implement fetch_document tool");
    },
  };
}

export function createResearchToolRegistry(
  reader: RetrievalUser,
): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(createCorpusSearchTool(reader));
  registry.register(createHostedSearchTool());
  registry.register(createFetchDocumentTool(reader));
  return registry;
}
