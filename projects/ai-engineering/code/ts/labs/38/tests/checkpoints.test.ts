import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/lore_rag_gateway.ts";

const labMod = await load<typeof LabModule>("lore_rag_gateway");

describe("Lab 38: Multi-Tenant Access-Filtered RAG Gateway & Streaming Citations", () => {
  it("Checkpoint 1: enforces team tenant boundary and access groups filtering", () => {
    const gateway = new labMod.LoreRagGateway();
    gateway.addDocument({
      id: "doc-1",
      teamId: "security",
      accessGroups: ["soc", "auditors"],
      title: "SOC 2 Type II Report",
      text: "Audit findings and controls verification.",
      embedding: [1, 0, 0],
    });
    gateway.addDocument({
      id: "doc-2",
      teamId: "security",
      accessGroups: ["exec"],
      title: "Executive Compensation Audit",
      text: "Confidential executive review.",
      embedding: [0, 1, 0],
    });
    gateway.addDocument({
      id: "doc-3",
      teamId: "platform",
      accessGroups: ["soc"],
      title: "Platform Key Rotation Policy",
      text: "Key management procedures.",
      embedding: [0, 0, 1],
    });

    const user: LabModule.UserContext = {
      userId: "u-101",
      teamId: "security",
      roles: ["analyst"],
      accessGroups: ["soc"],
    };

    const accessible = gateway.filterDocumentsForUser(user);
    expect(accessible).toHaveLength(1);
    expect(accessible[0].id).toBe("doc-1");
  });

  it("Checkpoint 2: computes cosine similarity and ranks accessible documents", () => {
    const gateway = new labMod.LoreRagGateway();
    gateway.addDocument({
      id: "doc-high",
      teamId: "eng",
      accessGroups: ["dev"],
      title: "Microservice RPC latency specs",
      text: "Target P99 latency is 15ms.",
      embedding: [0.9, 0.1, 0.0],
    });
    gateway.addDocument({
      id: "doc-low",
      teamId: "eng",
      accessGroups: ["dev"],
      title: "Office lunch policy",
      text: "Catering arrives at 12:30 PM.",
      embedding: [0.1, 0.9, 0.0],
    });

    const user: LabModule.UserContext = {
      userId: "u-202",
      teamId: "eng",
      roles: ["developer"],
      accessGroups: ["dev"],
    };

    const ranked = gateway.rankDocuments(user, [1.0, 0.0, 0.0], 2);
    expect(ranked).toHaveLength(2);
    expect(ranked[0].doc.id).toBe("doc-high");
    expect(ranked[0].score).toBeGreaterThan(0.9);
    expect(ranked[1].doc.id).toBe("doc-low");
  });

  it("Checkpoint 3: generates sequential SSE stream events with delta and citation types", () => {
    const gateway = new labMod.LoreRagGateway();
    const rankedDocs: LabModule.RankedDocument[] = [
      {
        doc: {
          id: "doc-k8s",
          teamId: "infra",
          accessGroups: ["sre"],
          title: "Kubernetes Cluster Auto-scaler Guide",
          text: "Horizontal Pod Autoscalers scale pods based on metrics.",
          embedding: [1, 0, 0],
        },
        score: 0.95,
      },
    ];

    const events = gateway.generateStreamEvents(
      "How does autoscaling work?",
      rankedDocs,
    );
    expect(events.length).toBeGreaterThanOrEqual(3);

    const types = events.map((e) => e.event);
    expect(types).toContain("delta");
    expect(types).toContain("citation");
    expect(types).toContain("finish");

    const citationEvent = events.find((e) => e.event === "citation");
    if (!citationEvent) throw new Error("citation event is missing");
    const parsedData = JSON.parse(citationEvent.data);
    expect(parsedData.docId).toBe("doc-k8s");
    expect(parsedData.score).toBe(0.95);
  });
});
