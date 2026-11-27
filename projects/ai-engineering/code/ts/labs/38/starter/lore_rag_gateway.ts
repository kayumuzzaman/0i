/**
 * Lab 38 Starter: Multi-Tenant Access-Filtered RAG Gateway with Streaming Citations
 * Complete the TODO sections to pass all checkpoints.
 */

export interface UserContext {
  userId: string;
  teamId: string;
  roles: string[];
  accessGroups: string[];
}

export interface KnowledgeDocument {
  id: string;
  teamId: string;
  accessGroups: string[];
  title: string;
  text: string;
  embedding: number[];
}

export interface RankedDocument {
  doc: KnowledgeDocument;
  score: number;
}

export interface StreamEvent {
  id: number;
  event: "delta" | "citation" | "finish";
  data: string;
}

export class LoreRagGateway {
  private docs: KnowledgeDocument[] = [];

  addDocument(doc: KnowledgeDocument): void {
    this.docs.push(doc);
  }

  filterDocumentsForUser(_user: UserContext): KnowledgeDocument[] {
    // TODO: Filter documents strictly by user.teamId and matching user.accessGroups
    return [];
  }

  cosineSimilarity(_a: number[], _b: number[]): number {
    // TODO: Compute cosine similarity between vectors a and b
    return 0;
  }

  rankDocuments(
    _user: UserContext,
    _queryEmbedding: number[],
    _topK = 3,
  ): RankedDocument[] {
    // TODO: Filter accessible documents, score by cosine similarity, and return topK
    return [];
  }

  generateStreamEvents(
    _query: string,
    _rankedDocs: RankedDocument[],
  ): StreamEvent[] {
    // TODO: Generate sequence of delta, citation, and finish SSE events
    return [];
  }
}
