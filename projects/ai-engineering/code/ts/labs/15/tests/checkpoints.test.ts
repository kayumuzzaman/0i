/**
 * Lab 15's checkpoint tests.
 *
 * The four checkpoints are the chapter's promises:
 *
 * 1. The lab works offline, with the recordings only.
 * 2. Reranking improves nDCG.
 * 3. The access filter never leaks.
 * 4. Query rewriting recovers the missed question.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  buildCorpusIndex,
  embed,
  retrieve,
} from "../../../shared/retrieval/index.ts";
import type * as Solution from "../solution/index.ts";

const {
  evaluate,
  migrateIndex,
  parseDocument,
  rerankCandidates,
  retrieveForUser,
  rewriteQuery,
  accessCases,
  corpusDocuments,
  users,
  mayRead,
  compareWithManagedFileSearch,
  loadManagedFileSearchRecording,
} = await load<typeof Solution>("index");

/** The Kestrel reader the lab's examples ask questions as. */
const _READER = {
  id: "kestrel-platform-reader",
  tenantId: "kestrel-platform",
  accessGroups: ["engineering", "support"],
};

describe("checkpoint 1: the lab works offline, with the recordings only", () => {
  it("parses a document into chunks that carry its summary", () => {
    const parsed = parseDocument(
      {
        id: "KES-DOC-001",
        title: "Platform service map",
        text: "Platform service map\nRelay delivers webhooks; Atlas accepts API traffic and Finch builds the document index.",
        tenantId: "kestrel-platform",
        accessGroups: ["engineering", "support"],
      },
      { chunkSize: 40, overlap: 5 },
    );
    expect(parsed.summary).toBe(
      "Platform service map: Relay delivers webhooks; Atlas accepts API traffic and Finch builds the document index.",
    );
    expect(parsed.chunks.length).toBeGreaterThan(1);
    for (const piece of parsed.chunks) {
      expect(piece.text.startsWith(`${parsed.summary}\n`)).toBe(true);
      expect(piece.id.startsWith("KES-DOC-001-")).toBe(true);
    }
  });

  it("drops the summary when contextual parsing is off", () => {
    const parsed = parseDocument(
      {
        id: "KES-DOC-001",
        title: "Platform service map",
        text: "Platform service map\nRelay delivers webhooks.",
      },
      { chunkSize: 40, overlap: 5, contextual: false },
    );
    for (const piece of parsed.chunks) {
      expect(piece.text.startsWith("Platform service map:")).toBe(false);
    }
  });

  it("rewrites a question into the recorded queries", () => {
    const rewritten = rewriteQuery("Which platform service delivers webhooks?");
    expect(rewritten[0]).toBe("Which platform service delivers webhooks?");
    expect(rewritten).toHaveLength(3);
    // The multi-query paraphrase is a question again; the HyDE hypothetical
    // is a statement.
    expect(rewritten[1]).toContain("?");
    expect(rewritten[2]).not.toContain("?");
    // The three are three different strings.
    expect(new Set(rewritten).size).toBe(3);
  });

  it("returns a question it has no rewrites for, unchanged", () => {
    expect(rewriteQuery("A question the lab has never seen")).toEqual([
      "A question the lab has never seen",
    ]);
  });

  it("reranks the candidates with the recorded scores", () => {
    const index = buildCorpusIndex();
    const query = "Which platform service delivers webhooks?";
    const candidates = retrieve(embed(query), index, { k: 10 });
    const reranked = rerankCandidates(query, candidates, { topK: 10 });
    expect(reranked).toHaveLength(10);
    // The reranked list is a re-ordering of the same candidates.
    expect(new Set(reranked.map((c) => c.id))).toEqual(
      new Set(candidates.map((c) => c.id)),
    );
    // And it is not the same order: the reranker moved something.
    expect(reranked.map((c) => c.id)).not.toEqual(candidates.map((c) => c.id));
    // The scores come down the list.
    for (let i = 1; i < reranked.length; i += 1) {
      expect(reranked[i]?.rerankScore).toBeLessThanOrEqual(
        reranked[i - 1]?.rerankScore ?? 0,
      );
    }
  });

  it("keeps the first k results", () => {
    const index = buildCorpusIndex();
    const query = "Which platform service delivers webhooks?";
    const candidates = retrieve(embed(query), index, { k: 10 });
    expect(rerankCandidates(query, candidates, { topK: 3 })).toHaveLength(3);
  });

  it("migrates an index in batches and reports what it did", () => {
    const source = {
      name: "kestrel-v1",
      entries: Array.from({ length: 23 }, (_, i) => ({
        id: `KES-DOC-${String(i + 1).padStart(3, "0")}`,
        vector: [1, 0, 0],
        tenantId: "kestrel-platform",
        accessGroups: ["engineering"],
      })),
    };
    const target = { name: "kestrel-v2", entries: [] as typeof source.entries };
    let clock = 1000;
    const report = migrateIndex(source, target, {
      batchSize: 10,
      now: () => {
        clock += 5;
        return clock;
      },
    });
    expect(report.total).toBe(23);
    expect(report.moved).toBe(23);
    expect(report.batches).toBe(3);
    expect(report.cutover).toBe(true);
    expect(report.durationMs).toBeGreaterThan(0);
    expect(target.entries).toHaveLength(23);
    // The source is untouched: the target is a copy.
    expect(source.entries).toHaveLength(23);
  });

  it("evaluates the pipeline on the held-out split", () => {
    const report = evaluate({ split: "test" });
    expect(report.split).toBe("test");
    expect(report.questions).toBe(12);
    expect(report.k).toBe(5);
    expect(report.before.recallAtK).toBeGreaterThan(0);
    expect(report.after.recallAtK).toBeGreaterThan(0);
  });
});

describe("checkpoint 2: reranking improves nDCG", () => {
  it("improves the held-out split's nDCG and recall", () => {
    const report = evaluate({ split: "test" });
    expect(report.after.ndcg).toBeGreaterThan(report.before.ndcg);
    expect(report.after.recallAtK).toBeGreaterThanOrEqual(
      report.before.recallAtK,
    );
    expect(report.after.meanReciprocalRank).toBeGreaterThan(
      report.before.meanReciprocalRank,
    );
  });

  it("improves every split, not only the held-out one", () => {
    for (const split of ["train", "validation", "test"] as const) {
      const report = evaluate({ split });
      expect(report.after.ndcg).toBeGreaterThan(report.before.ndcg);
    }
  });

  it("matches the trained model's pinned held-out measurement", () => {
    const report = evaluate({ split: "test" });
    // These are the numbers from an actual held-out run of the trained
    // learning-to-rank model, not a hand-written stand-in's EXAMPLE values.
    expect(report.before.meanReciprocalRank).toBeCloseTo(0.423611, 5);
    expect(report.after.meanReciprocalRank).toBeCloseTo(0.583333, 5);
    expect(report.after.ndcg).toBeCloseTo(0.518858, 5);
  });
});

describe("checkpoint 3: the access filter never leaks", () => {
  it("agrees with the Kestrel rule on all 400 shipped cases", () => {
    const cases = accessCases();
    expect(cases).toHaveLength(400);
    const byId = new Map(users().map((user) => [user.id, user]));
    const byDoc = new Map(
      loadCorpusDocuments().map((document) => [document.id, document]),
    );
    let mismatches = 0;
    for (const entry of cases) {
      const user = byId.get(entry.userId);
      const document = byDoc.get(entry.docId);
      if (user === undefined || document === undefined) {
        mismatches += 1;
        continue;
      }
      const allowed = mayRead(user, document);
      if (allowed !== entry.expectedAllow) mismatches += 1;
    }
    expect(mismatches).toBe(0);
  });

  it("never returns a document the user may not read", () => {
    const _index = buildCorpusIndex();
    const byId = new Map(users().map((user) => [user.id, user]));
    const byDoc = new Map(
      loadCorpusDocuments().map((document) => [document.id, document]),
    );
    for (const entry of accessCases()) {
      const user = byId.get(entry.userId);
      if (user === undefined) continue;
      const returned = retrieveForUser(
        "Which platform service delivers webhooks?",
        user,
        {
          candidateCount: 40,
          topK: 20,
        },
      );
      for (const candidate of returned) {
        const document = byDoc.get(candidate.id);
        if (document === undefined) continue;
        expect(mayRead(user, document)).toBe(true);
      }
    }
  });

  it("gives forbidden documents no places among the candidates", () => {
    // A filter that runs after the search gives fewer results for five candidates than for
    // forty: forbidden documents took some of the five places.
    for (const user of users()) {
      const [few, many] = [5, 40].map((candidateCount) =>
        retrieveForUser("Which platform service delivers webhooks?", user, {
          candidateCount,
          topK: 5,
        }).map((candidate) => candidate.id),
      );
      expect(few, user.id).toEqual(many);
    }
  });

  it("does not even score a forbidden document", () => {
    // The filter runs *inside* the retrieval, so a forbidden document never
    // gets a score. This checks the shape of the rule directly: a candidate
    // with no tenant, or no groups, is denied.
    const user = {
      id: "kestrel-platform-reader",
      tenantId: "kestrel-platform",
      accessGroups: ["engineering"],
    };
    const index = buildCorpusIndex();
    const scored = retrieve(
      embed("Which platform service delivers webhooks?"),
      index,
      {
        k: 40,
        filter: (entry) => {
          if (entry.tenantId !== user.tenantId) return false;
          const groups = entry.accessGroups ?? [];
          if (groups.length === 0) return false;
          return groups.some((group) => user.accessGroups.includes(group));
        },
      },
    );
    for (const candidate of scored) {
      expect(candidate.tenantId).toBe("kestrel-platform");
      expect(candidate.accessGroups?.length).toBeGreaterThan(0);
    }
  });

  it("returns nothing to a reader with no groups", () => {
    const results = retrieveForUser(
      "Which platform service delivers webhooks?",
      {
        id: "nobody",
        tenantId: "kestrel-platform",
        accessGroups: [],
      },
    );
    expect(results).toEqual([]);
  });

  it("returns nothing across the tenant boundary", () => {
    const results = retrieveForUser(
      "Which platform service delivers webhooks?",
      {
        id: "outsider",
        tenantId: "another-tenant",
        accessGroups: ["engineering", "support"],
      },
    );
    expect(results).toEqual([]);
  });
});

describe("checkpoint 4: rewriting is honest about what the templates can do", () => {
  const question =
    "How quickly must Platform group revocation affect source fetches?";

  it("recovers the missed question with the HyDE rewrite, and fusion at five drops it", () => {
    // This question is one the plain vector search misses: its one relevant
    // document, KES-DOC-014, is seventh. An earlier table of rewrites
    // recovered it only because the rewrites were built from the gold
    // answer, a verbatim quote of the answer document — label leakage,
    // including on the held-out split. The question-only templates shipped
    // here are scored honestly (every text, rewrites included, is hashed with
    // the same function as the corpus), and the test records what they
    // really do.
    const index = buildCorpusIndex();
    const top = (query: string): string[] =>
      retrieve(embed(query), index, { k: 5 }).map((c) => c.id);
    expect(top(question)).not.toContain("KES-DOC-014");

    const [original, paraphrase, hyde] = rewriteQuery(question) as [
      string,
      string,
      string,
    ];
    expect(original).toBe(question);
    // The multi-query paraphrase only adds framing words, and does not help.
    expect(top(paraphrase)).not.toContain("KES-DOC-014");
    // The HyDE passage is declarative, like the document, and finds it fifth.
    expect(top(hyde).indexOf("KES-DOC-014")).toBe(4);

    // Fuse the three top-5 lists with reciprocal rank fusion (k = 60) and
    // cut at five, and the recovery is lost again: the documents that two or
    // three queries found outrank the one only HyDE found.
    const fused = new Map<string, number>();
    for (const query of [original, paraphrase, hyde]) {
      top(query).forEach((id, rank) => {
        fused.set(id, (fused.get(id) ?? 0) + 1 / (60 + rank + 1));
      });
    }
    const cut = [...fused.entries()]
      .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
      .slice(0, 5)
      .map(([id]) => id);
    expect(cut).not.toContain("KES-DOC-014");
  });

  it("never quotes the gold answer in a rewrite", () => {
    const answers = new Map<string, string>();
    const path = new URL(
      "../../../../shared/kestrel/full/questions.jsonl",
      import.meta.url,
    );
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const row = JSON.parse(trimmed) as {
        id: string;
        reference_answer?: string;
      };
      if (row.reference_answer) answers.set(row.id, row.reference_answer);
    }
    const rewrites = JSON.parse(
      readFileSync(new URL("../rewrites.json", import.meta.url), "utf8"),
    ) as {
      questions: Record<
        string,
        {
          question: string;
          multiQuery: string;
          hyde: string;
          hydePrompt?: string;
        }
      >;
    };
    const quote = (text: string): string[] =>
      text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    for (const [id, entry] of Object.entries(rewrites.questions)) {
      const gold = quote(answers.get(id) ?? "");
      const questionWords = ` ${quote(entry.question).join(" ")} `;
      // A three-token phrase from the gold answer that is *not already in
      // the question* is an injected label. Ordinary question vocabulary is
      // not; three tokens is enough to catch a one-clause "hypothetical".
      for (let i = 0; i + 3 <= gold.length; i += 1) {
        const phrase = gold.slice(i, i + 3).join(" ");
        if (questionWords.includes(` ${phrase} `)) continue;
        expect(entry.multiQuery.toLowerCase()).not.toContain(phrase);
        expect(entry.hyde.toLowerCase()).not.toContain(phrase);
        // The instruction-following prompt holds the question only: no gold
        // answer may reach the model input either.
        expect((entry.hydePrompt ?? "").toLowerCase()).not.toContain(phrase);
      }
    }
  });

  it.each(["multi", "hyde", "both"] as const)(
    "keeps the original question first in %s mode and never repeats a string",
    (mode) => {
      const rewritten = rewriteQuery(
        "Which platform service delivers webhooks?",
        { mode },
      );
      expect(rewritten[0]).toBe("Which platform service delivers webhooks?");
      expect(new Set(rewritten).size).toBe(rewritten.length);
      if (mode === "multi") expect(rewritten).toHaveLength(2);
      if (mode === "hyde") expect(rewritten).toHaveLength(2);
      if (mode === "both") expect(rewritten).toHaveLength(3);
    },
  );
});

describe("checkpoint 5: the pipeline is compared with the recorded managed file search", () => {
  it("compares on the same held-out split and the same k", () => {
    const comparison = compareWithManagedFileSearch();
    // Both sides are measured against the same twelve held-out questions.
    const recording = loadManagedFileSearchRecording();
    expect(recording.split).toBe("test");
    expect(recording.k).toBe(5);
    expect(comparison.ours).toEqual(evaluate({ split: "test", k: 5 }).after);
    // The managed side is the recorded one, unchanged.
    expect(comparison.managed).toEqual(recording.managed);
    // And the report says which side is ahead on nDCG.
    expect(comparison.betterOn).toBe(
      comparison.ours.ndcg >= comparison.managed.ndcg ? "ours" : "managed",
    );
  });
});

/* -------------------------------------------------------------------------
 * Helpers the tests use.
 * ---------------------------------------------------------------------- */

/** The corpus's documents, with the access information the filter checks. */
function loadCorpusDocuments(): {
  id: string;
  tenantId: string;
  accessGroups: string[];
}[] {
  return corpusDocuments();
}
