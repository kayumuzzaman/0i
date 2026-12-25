/**
 * Lore Chapter 38 Example: Multi-Tenant RAG Pipeline
 * Demonstrates tenant and group filtering, a placeholder embedding, and a fixed answer with citations.
 */

export interface DocumentRecord {
  id: string;
  teamId: string;
  accessGroups: string[];
  title: string;
  content: string;
  score: number;
}

export class LoreRagPipeline {
  generateEmbedding(_text: string): { dim: number; norm: number } {
    // Stands in for an in-process ONNX MiniLM-L6-v2 model. Nothing is computed.
    return { dim: 384, norm: 1.0 };
  }

  filterAndRetrieve(
    teamId: string,
    userGroups: string[],
    _query: string,
  ): DocumentRecord[] {
    const documents: DocumentRecord[] = [
      {
        id: "doc_kafka_01",
        teamId: "platform",
        accessGroups: ["eng", "infra"],
        title: "Kafka partition rebalance protocol and coordinator brokers",
        content:
          "Kafka consumer groups rebalance automatically when partitions are reassigned.",
        score: 0.942,
      },
      {
        id: "doc_runbook_04",
        teamId: "platform",
        accessGroups: ["infra"],
        title: "Incident runbook for stuck partition consumer groups",
        content: "Runbook procedures for unsticking rebalancing consumers.",
        score: 0.825,
      },
      {
        id: "doc_exec_confidential",
        teamId: "platform",
        accessGroups: ["exec"],
        title: "Executive roadmap for platform infrastructure",
        content: "Confidential future plans.",
        score: 0.99,
      },
      {
        id: "doc_other_team",
        teamId: "marketing",
        accessGroups: ["eng"],
        title: "Marketing campaign analytics",
        content: "Analytics dashboard.",
        score: 0.89,
      },
    ];

    return documents.filter((doc) => {
      if (doc.teamId !== teamId) return false;
      return doc.accessGroups.some((g) => userGroups.includes(g));
    });
  }

  synthesizeAnswer(_query: string, docs: DocumentRecord[]): string {
    const citations = docs.map((d) => `[${d.id}]`);
    return `Kafka partition rebalance is coordinated by the group coordinator broker ${citations[0]}. During consumer group rebalancing, partitions are reassigned according to the configured assignor strategy ${citations[0]}. In case of heartbeats timeout, failover procedures trigger as documented in runbook ${citations[1]}.`;
  }
}

export function runDemo(): void {
  const pipeline = new LoreRagPipeline();
  const user = { id: "alice", teamId: "platform", groups: ["eng", "infra"] };
  const query = "How do Kafka brokers handle partition rebalance?";

  console.log("=== Lore Multi-Tenant RAG Pipeline ===");
  console.log(
    `User: ${user.id} (Team: ${user.teamId}, Groups: [${user.groups.join(", ")}])`,
  );
  console.log(`Query: '${query}'\n`);

  console.log(
    "[1] Embedding Query (simulated: no model runs, the vector is a placeholder)...",
  );
  const emb = pipeline.generateEmbedding(query);
  console.log(
    `    Embedding vector dim: ${emb.dim}, norm: ${emb.norm.toFixed(4)}\n`,
  );

  console.log("[2] Access-Filtered Retrieval:");
  const docs = pipeline.filterAndRetrieve(user.teamId, user.groups, query);
  console.log(`    Matched ${docs.length} documents:`);
  for (const doc of docs) {
    console.log(
      `    - ${doc.id} (score: ${doc.score.toFixed(3)}, groups: [${doc.accessGroups.join(", ")}]): ${doc.title}`,
    );
  }
  console.log();

  console.log("[3] Synthesizing Cited Response:");
  const answer = pipeline.synthesizeAnswer(query, docs);
  console.log(`    Answer: ${answer}\n`);

  console.log(`Status: Turn completed with ${docs.length} valid citations.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDemo();
}
