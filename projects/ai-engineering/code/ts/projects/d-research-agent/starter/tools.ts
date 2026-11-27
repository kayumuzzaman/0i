/**
 * Research Tools implementation for Project D: Deep Research Agent (starter).
 *
 * Follow the steps to implement search across the cached Kestrel corpus using
 * `shared/retrieval` and wrap tools in `shared/agents` contracts.
 */

import {
  type ToolDefinition,
  ToolRegistry,
} from "../../../shared/agents/index.ts";
import type { SearchResult } from "./types.ts";

/**
 * Step 2: Implement internal corpus search using `shared/retrieval`.
 */
export function createCorpusSearchTool(): ToolDefinition<
  { query: string; limit?: number },
  SearchResult[]
> {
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

/**
 * Step 3: Implement hosted search tool.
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
 * Step 4: Implement document fetch tool.
 */
export function createFetchDocumentTool(): ToolDefinition<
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

export function createResearchToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(createCorpusSearchTool());
  registry.register(createHostedSearchTool());
  registry.register(createFetchDocumentTool());
  return registry;
}
