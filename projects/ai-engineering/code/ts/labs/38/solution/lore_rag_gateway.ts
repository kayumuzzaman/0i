/**
 * Lab 38 Solution: Multi-Tenant Access-Filtered RAG Gateway with Streaming Citations
 */
import { liveProvider } from "../../../shared/live/index.ts";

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

  filterDocumentsForUser(user: UserContext): KnowledgeDocument[] {
    return this.docs.filter((d) => {
      if (d.teamId !== user.teamId) return false;
      return d.accessGroups.some((g) => user.accessGroups.includes(g));
    });
  }

  cosineSimilarity(a: number[], b: number[]): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  rankDocuments(
    user: UserContext,
    queryEmbedding: number[],
    topK = 3,
  ): RankedDocument[] {
    const accessible = this.filterDocumentsForUser(user);
    const scored = accessible.map((doc) => ({
      doc,
      score: this.cosineSimilarity(queryEmbedding, doc.embedding),
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  generateStreamEvents(
    query: string,
    rankedDocs: RankedDocument[],
  ): StreamEvent[] {
    const events: StreamEvent[] = [];
    let eventId = 1;

    // Emits text chunks
    events.push({
      id: eventId++,
      event: "delta",
      data: JSON.stringify({ text: "Based on internal knowledge:\n" }),
    });

    const live = liveProvider();
    if (live) {
      // LIVE=1: the answer text comes from a local model given only the documents
      // this user may read (shared/live); citations stay below.
      const context = rankedDocs
        .map((i) => `[${i.doc.id}] ${i.doc.title}: ${i.doc.text}`)
        .join("\n\n");
      const answer = live.chatSync([
        {
          role: "system",
          content: `Answer using only these documents, citing their ids:\n\n${context}`,
        },
        { role: "user", content: query },
      ]).text;
      events.push({
        id: eventId++,
        event: "delta",
        data: JSON.stringify({ text: answer }),
      });
    }
    for (const item of rankedDocs) {
      if (!live)
        events.push({
          id: eventId++,
          event: "delta",
          data: JSON.stringify({
            text: `From ${item.doc.title}: ${item.doc.text.slice(0, 40)}... `,
          }),
        });
      events.push({
        id: eventId++,
        event: "citation",
        data: JSON.stringify({
          docId: item.doc.id,
          title: item.doc.title,
          score: Math.round(item.score * 1000) / 1000,
        }),
      });
    }

    events.push({
      id: eventId++,
      event: "finish",
      data: JSON.stringify({
        reason: "completed",
        citationsCount: rankedDocs.length,
      }),
    });

    return events;
  }
}
