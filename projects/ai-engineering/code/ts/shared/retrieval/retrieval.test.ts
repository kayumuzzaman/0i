/**
 * The shared retrieval layer's own tests.
 *
 * These cover the embedding lookup, the cosine similarity, the chunker, the
 * index, the top-k retrieval, the reranker and — the one that matters most —
 * the permission filter, which is checked against all **400** of the Kestrel
 * ACL cases.
 *
 * `code/py/shared/retrieval/` holds the Python twin of this suite, and the two
 * assert the same numbers, so a reader who moves between the TypeScript and
 * the Python side of the book sees one ranking, not two.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { meanReciprocalRank, ndcg, recallAtK } from "../metrics/index.ts";
import {
  accessPredicate,
  anomalyScore,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  centroid,
  chunk,
  cosineSimilarity,
  embed,
  embedBatch,
  hashVector,
  loadCorpus,
  rerank,
  retrieve,
  searchIndex,
  tokenize,
} from "./index.ts";

/** One row of the Kestrel ACL cases. */
type AclCase = {
  id: string;
  user_id: string;
  doc_id: string;
  expected_allow: boolean;
  reason: string;
};

/** One Kestrel user, with the groups that decide what they may read. */
type KestrelUser = {
  id: string;
  tenant_id: string;
  access_groups: string[];
};

/** One Kestrel document, with the tenant and groups that guard it. */
type KestrelDocument = {
  id: string;
  tenant_id: string;
  access_groups: string[];
};

const KESTREL = new URL("../../../shared/kestrel/full/", import.meta.url);

function readJsonl<T>(name: string): T[] {
  const source = readFileSync(new URL(name, KESTREL), "utf8");
  const rows: T[] = [];
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    // The file's first line is a `#` comment naming the synthetic fiction.
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    rows.push(JSON.parse(trimmed) as T);
  }
  return rows;
}

const ACL_CASES = readJsonl<AclCase>("acl_cases.jsonl");
const USERS = readJsonl<KestrelUser>("users.jsonl");
const DOCUMENTS = readJsonl<KestrelDocument>("documents.jsonl");

describe("the shared retrieval layer", () => {
  it("reads the 400 ACL cases and the users and documents they name", () => {
    expect(ACL_CASES).toHaveLength(400);
    expect(USERS).toHaveLength(10);
    expect(DOCUMENTS).toHaveLength(40);
    // The file's first line is a `#` comment; it must be skipped, not parsed.
    expect(ACL_CASES[0]?.id).toBe("KES-ACL-0001");
  });

  describe("the embedding lookup", () => {
    it("returns the stored vector for a text the corpus holds", () => {
      const corpus = loadCorpus();
      const question = corpus.questions[0];
      expect(question).toBeDefined();
      const vector = embed(question?.text ?? "");
      expect(vector).toEqual(question?.vector);
      // The vector is a unit vector: its length is 1.
      const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
      expect(norm).toBeCloseTo(1, 12);
    });

    it("returns the stored vector for a document's text too", () => {
      const corpus = loadCorpus();
      const document = corpus.documents[0];
      expect(document).toBeDefined();
      expect(embed(document?.text ?? "")).toEqual(document?.vector);
    });

    it("returns the text's own hashed vector for a text the corpus does not hold", () => {
      // A text nobody wrote. The rule: the text's own hashed vector, the
      // same function that made every stored vector — never a neighbour's.
      const unknown = "how do I rotate the signing key for a webhook";
      const vector = embed(unknown);
      expect(vector).toEqual(hashVector(unknown));
      // Surrounding whitespace is trimmed first, as for a corpus text.
      expect(embed(`  ${unknown}\n`)).toEqual(vector);
      // And it is deterministic: the same call gives the same vector.
      expect(embed(unknown)).toEqual(vector);
    });

    it("stores, for every corpus text, exactly the hashed vector of that text", () => {
      // This is why the fallback is honest: a corpus text and an unknown text
      // are embedded by the same function.
      const corpus = loadCorpus();
      const entries = [...corpus.documents, ...corpus.questions];
      expect(entries).toHaveLength(140);
      for (const entry of entries) {
        expect(hashVector(entry.text)).toEqual(entry.vector);
      }
    });

    it("no longer scores any document a perfect 1.0 for a new question", () => {
      // The old rule returned the nearest stored vector, so one document
      // scored exactly 1.0 for every question the corpus did not hold.
      const index = buildCorpusIndex();
      const hits = retrieve(embed("How do I rotate the signing key?"), index, {
        k: 40,
      });
      expect(hits[0]?.id).toBe("KES-DOC-019");
      expect(hits[0]?.score).toBeCloseTo(0.5092, 4);
      for (const hit of hits) expect(hit.score).toBeLessThan(0.99);
    });

    it("batches without changing the order or the answers", () => {
      const corpus = loadCorpus();
      const texts = corpus.questions
        .slice(0, 5)
        .map((question) => question.text);
      const batch = embedBatch(texts);
      expect(batch).toHaveLength(5);
      texts.forEach((text, index) => {
        expect(batch[index]).toEqual(embed(text));
      });
    });

    it("refuses anything that is not a string", () => {
      expect(() => embed(42 as unknown as string)).toThrow();
      expect(() => embedBatch("nope" as unknown as string[])).toThrow();
    });
  });

  describe("the cosine similarity", () => {
    it("scores a vector against itself as 1", () => {
      expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 12);
    });

    it("scores a vector against its opposite as -1 and against a right angle as 0", () => {
      expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 12);
      expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 12);
    });

    it("scores a zero vector as 0 rather than NaN", () => {
      expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
      expect(cosineSimilarity([0, 0], [0, 0])).toBe(0);
    });

    it("compares truncated vectors over their common prefix", () => {
      // The Matryoshka exercise in Chapter 12 truncates a vector. Both vectors
      // are cut to the shorter one, so a 2-dimensional vector scores against a
      // 4-dimensional one as if it were a 2-dimensional vector all along:
      // dot = 1*1 + 2*2 = 5, |a| = |b| = sqrt(5), so 5 / 5 = 1.
      expect(cosineSimilarity([1, 2, 3, 4], [1, 2])).toBeCloseTo(1, 12);
      // The truncation really does bite when the vectors disagree: [1, 1]
      // against [1, 0] is 1 / sqrt(2), not 1.
      expect(cosineSimilarity([1, 1], [1, 0])).toBeCloseTo(1 / Math.SQRT2, 12);
    });
  });

  describe("the chunker", () => {
    const text =
      "Atlas accepts API traffic. Relay delivers webhooks.\n\nFinch builds the index. The database is the authority.";

    it("cuts a fixed window with the requested size and overlap", () => {
      const pieces = chunk(text, {
        chunkSize: 20,
        overlap: 5,
        documentId: "KES-DOC-001",
      });
      expect(pieces.length).toBeGreaterThan(1);
      expect(pieces[0]?.text.length).toBe(20);
      expect(pieces[0]?.id).toBe("KES-DOC-001-0");
      expect(pieces[1]?.id).toBe("KES-DOC-001-1");
      // The window advances by chunkSize - overlap.
      expect(pieces[1]?.start).toBe(15);
    });

    it("cuts on sentence boundaries when asked to", () => {
      // A chunk size of 45 fits two of the three sentences (27 + 1 + 23 = 51
      // is over 45, so the first chunk holds the first sentence and the
      // second holds the second one only if it fits on its own).
      const pieces = chunk(text, { strategy: "sentence", chunkSize: 30 });
      expect(pieces.map((piece) => piece.text)).toEqual([
        "Atlas accepts API traffic.",
        "Relay delivers webhooks.",
        "Finch builds the index.",
        "The database is the authority.",
      ]);
      expect(pieces[0]?.start).toBe(0);
      // "Atlas accepts API traffic." is 26 characters, then a space, so the
      // second sentence starts at 27.
      expect(pieces[0]?.end).toBe(26);
      expect(pieces[1]?.start).toBe(27);
    });

    it("packs whole paragraphs into chunks when asked to", () => {
      // With a chunk size of 200 both paragraphs fit into one chunk, because
      // the paragraph strategy packs whole paragraphs and never splits one
      // that fits.
      const pieces = chunk(text, { strategy: "paragraph", chunkSize: 200 });
      expect(pieces).toHaveLength(1);
      expect(pieces[0]?.text.startsWith("Atlas accepts")).toBe(true);
      expect(pieces[0]?.text.endsWith("authority.")).toBe(true);
      // With a chunk size of 60 the first paragraph is one chunk and the
      // second is another, because 51 + 55 = 106 is over 60.
      const smaller = chunk(text, { strategy: "paragraph", chunkSize: 60 });
      expect(smaller).toHaveLength(2);
      expect(smaller[0]?.text).toBe(
        "Atlas accepts API traffic. Relay delivers webhooks.",
      );
      expect(smaller[1]?.text).toBe(
        "Finch builds the index. The database is the authority.",
      );
    });

    it("counts the gaps between sentences and paragraphs too", () => {
      // A chunk is a slice of the text, so the space between two sentences
      // and the blank line between two paragraphs are part of its length.
      const sentences = chunk("Aa b. ".repeat(60).trim(), {
        strategy: "sentence",
        chunkSize: 100,
      });
      expect(sentences.map((piece) => piece.text.length)).toEqual([
        95, 95, 95, 71,
      ]);
      // Two paragraphs of 20 characters and a blank line are 42.
      const two = `${"a".repeat(20)}\n\n${"b".repeat(20)}`;
      expect(chunk(two, { strategy: "paragraph", chunkSize: 41 })).toHaveLength(
        2,
      );
      expect(chunk(two, { strategy: "paragraph", chunkSize: 42 })).toHaveLength(
        1,
      );
    });

    it("gives no chunks for an empty text", () => {
      expect(chunk("")).toEqual([]);
    });

    it("refuses a chunk size below one and an overlap that never advances", () => {
      expect(() => chunk(text, { chunkSize: 0 })).toThrow();
      expect(() => chunk(text, { chunkSize: 10, overlap: 10 })).toThrow();
    });
  });

  describe("the index and the search", () => {
    it("returns the nearest neighbours, best first", () => {
      const index = buildIndex(
        [
          [1, 0],
          [0.9, 0.1],
          [0, 1],
        ],
        ["A", "B", "C"],
      );
      const results = searchIndex(index, [1, 0], 2);
      expect(results.map((result) => result.id)).toEqual(["A", "B"]);
      expect(results[0]?.score).toBeCloseTo(1, 12);
      expect(results[1]?.score).toBeCloseTo(0.9 / Math.sqrt(0.82), 12);
    });

    it("filters before it ranks, so a filtered document is never retrieved", () => {
      const index = buildIndex(
        [
          [1, 0],
          [0.9, 0.1],
        ],
        ["A", "B"],
      );
      const results = searchIndex(
        index,
        [1, 0],
        2,
        (entry) => entry.id !== "A",
      );
      expect(results.map((result) => result.id)).toEqual(["B"]);
    });

    it("never scores a quarantined document in the shipped corpus", () => {
      const index = buildCorpusIndex();
      // The graph keeps all 40 documents, so Chapter 13's walk is unchanged.
      expect(index.ids).toHaveLength(40);
      expect(index.retrievable?.filter((flag) => !flag)).toEqual([false]);
      const results = searchIndex(index, embed("webhooks"), 40);
      expect(results).toHaveLength(39);
      expect(results.map((result) => result.id)).not.toContain("KES-DOC-025");
    });

    it("skips entries tagged non-retrievable in a hand-built index", () => {
      const index = buildIndex(
        [
          [1, 0],
          [0.9, 0.1],
        ],
        ["A", "QUARANTINED"],
        { retrievable: [true, false] },
      );
      expect(searchIndex(index, [1, 0], 2).map((row) => row.id)).toEqual(["A"]);
      expect(() =>
        buildIndex([[1]], ["A"], { retrievable: [true, false] }),
      ).toThrow(RangeError);
    });

    it("refuses an index whose ids and vectors disagree", () => {
      expect(() => buildIndex([[1, 0]], ["A", "B"])).toThrow();
    });

    it("returns nothing for an empty index", () => {
      expect(searchIndex(buildIndex([], []), [1, 0], 3)).toEqual([]);
    });

    it("retrieves over the shipped corpus", () => {
      const index = buildCorpusIndex();
      const corpus = loadCorpus();
      const question = corpus.questions.find(
        (entry) => entry.id === "KES-QUESTION-001",
      );
      expect(question).toBeDefined();
      const results = retrieve(embed(question?.text ?? ""), index, { k: 5 });
      expect(results).toHaveLength(5);
      // The scores come back in descending order.
      for (let i = 1; i < results.length; i += 1) {
        expect(results[i]?.score ?? 0).toBeLessThanOrEqual(
          results[i - 1]?.score ?? 0,
        );
      }
      // And the relevant document is in there.
      expect(results.map((result) => result.id)).toContain("KES-DOC-001");
    });

    it("carries the access information onto the results, so the filter can use it", () => {
      const index = buildCorpusIndex();
      const results = retrieve(embed("webhooks"), index, { k: 3 });
      for (const result of results) {
        expect(result.tenantId).toBeDefined();
        expect(result.accessGroups).toBeDefined();
      }
    });
  });

  describe("the access filter", () => {
    it("honours every one of the 400 ACL cases", () => {
      const users = new Map(USERS.map((user) => [user.id, user]));
      const documents = new Map(
        DOCUMENTS.map((document) => [document.id, document]),
      );
      const failures: string[] = [];
      for (const aclCase of ACL_CASES) {
        const user = users.get(aclCase.user_id);
        const document = documents.get(aclCase.doc_id);
        if (user === undefined || document === undefined) {
          failures.push(`${aclCase.id}: unknown user or document`);
          continue;
        }
        const candidates = [
          {
            id: document.id,
            score: 1,
            tenantId: document.tenant_id,
            accessGroups: document.access_groups,
          },
        ];
        const kept = applyAccessFilter(candidates, user.access_groups, {
          tenantId: user.tenant_id,
        });
        const allowed = kept.length === 1;
        if (allowed !== aclCase.expected_allow) {
          failures.push(
            `${aclCase.id} (${aclCase.reason}): expected ${aclCase.expected_allow}, got ${allowed}`,
          );
        }
      }
      expect(failures).toEqual([]);
    });

    it("fails closed when the caller's tenant is missing", () => {
      const candidates = [
        {
          id: "A",
          score: 1,
          tenantId: "kestrel-platform",
          accessGroups: ["engineering"],
        },
      ];
      // The group matches, but there is no tenant to check the boundary with.
      expect(applyAccessFilter(candidates, ["engineering"])).toEqual([]);
      expect(
        applyAccessFilter(candidates, ["engineering"], { tenantId: "" }),
      ).toEqual([]);
      expect(
        applyAccessFilter(candidates, ["engineering"], {
          tenantId: "kestrel-platform",
        }),
      ).toEqual(candidates);
    });

    it("builds the same read rule as an index-entry predicate", () => {
      const user = {
        tenantId: "kestrel-platform",
        accessGroups: ["engineering"],
      };
      const canRead = accessPredicate(user);
      expect(
        canRead({
          tenantId: "kestrel-platform",
          accessGroups: ["engineering"],
        }),
      ).toBe(true);
      expect(
        canRead({
          tenantId: "kestrel-commerce",
          accessGroups: ["engineering"],
        }),
      ).toBe(false);
      expect(canRead({ tenantId: "kestrel-platform", accessGroups: [] })).toBe(
        false,
      );
      expect(canRead({ accessGroups: ["engineering"] })).toBe(false);
      expect(
        retrieve(embed("webhooks"), buildCorpusIndex(), {
          k: 40,
          filter: canRead,
        }).every((row) => row.tenantId === user.tenantId),
      ).toBe(true);
      expect(accessPredicate({ tenantId: "", accessGroups: [] })({})).toBe(
        false,
      );
    });

    it("denies a document in another tenant even with a shared group", () => {
      const candidates = [
        {
          id: "KES-DOC-034",
          score: 1,
          tenantId: "kestrel-commerce",
          accessGroups: ["security"],
        },
      ];
      // The caller is in the platform tenant and has the security group.
      expect(
        applyAccessFilter(candidates, ["security"], {
          tenantId: "kestrel-platform",
        }),
      ).toEqual([]);
    });

    it("denies a document with no groups, and a caller with no groups", () => {
      const candidates = [
        { id: "A", score: 1, tenantId: "t", accessGroups: [] },
        { id: "B", score: 1, tenantId: "t", accessGroups: ["engineering"] },
      ];
      // A document with no access groups is denied to everyone.
      expect(
        applyAccessFilter(candidates, ["engineering"], { tenantId: "t" }),
      ).toEqual([
        { id: "B", score: 1, tenantId: "t", accessGroups: ["engineering"] },
      ]);
      // A caller with no groups is denied everything.
      expect(applyAccessFilter(candidates, [], { tenantId: "t" })).toEqual([]);
    });

    it("denies a candidate whose permissions are unknown", () => {
      // No tenant and no groups on the candidate: there is nothing to check,
      // so the safe answer is to deny it.
      expect(
        applyAccessFilter([{ id: "A", score: 1 }], ["engineering"], {
          tenantId: "kestrel-platform",
        }),
      ).toEqual([]);
    });

    it("keeps the candidates it allows in their original order", () => {
      const candidates = [
        { id: "A", score: 0.9, tenantId: "t", accessGroups: ["engineering"] },
        { id: "B", score: 0.8, tenantId: "t", accessGroups: ["finance"] },
        { id: "C", score: 0.7, tenantId: "t", accessGroups: ["engineering"] },
      ];
      expect(
        applyAccessFilter(candidates, ["engineering"], { tenantId: "t" }).map(
          (candidate) => candidate.id,
        ),
      ).toEqual(["A", "C"]);
    });
  });

  describe("the reranker", () => {
    it("re-orders by the recorded rerank score", () => {
      const candidates = [
        { id: "A", score: 0.9 },
        { id: "B", score: 0.8 },
        { id: "C", score: 0.7 },
      ];
      const reranked = rerank("query", candidates, {
        scores: { A: 0.1, B: 0.9, C: 0.5 },
      });
      expect(reranked.map((candidate) => candidate.id)).toEqual([
        "B",
        "C",
        "A",
      ]);
      expect(reranked[0]?.rerankScore).toBe(0.9);
      // And it says where each one came from.
      expect(reranked[0]?.originalRank).toBe(1);
      expect(reranked[2]?.originalRank).toBe(0);
    });

    it("keeps a candidate with no recorded score, after the ones that have one", () => {
      const candidates = [
        { id: "A", score: 0.9 },
        { id: "B", score: 0.8 },
      ];
      const reranked = rerank("query", candidates, { scores: { B: 0.1 } });
      expect(reranked.map((candidate) => candidate.id)).toEqual(["B", "A"]);
      expect(reranked[1]?.rerankScore).toBe(0);
    });

    it("keeps the original order when there are no scores at all", () => {
      const candidates = [
        { id: "A", score: 0.9 },
        { id: "B", score: 0.8 },
      ];
      expect(
        rerank("query", candidates).map((candidate) => candidate.id),
      ).toEqual(["A", "B"]);
    });

    it("keeps only the first k and drops the ones below the minimum score", () => {
      const candidates = [
        { id: "A", score: 0.9 },
        { id: "B", score: 0.8 },
        { id: "C", score: 0.7 },
      ];
      const reranked = rerank("query", candidates, {
        scores: { A: 0.5, B: 0.9, C: 0.2 },
        k: 2,
        minScore: 0.4,
      });
      expect(reranked.map((candidate) => candidate.id)).toEqual(["B", "A"]);
    });
  });

  describe("the hashing", () => {
    it("splits a text into lowercased word tokens", () => {
      expect(tokenize("Atlas accepts API traffic.")).toEqual([
        "atlas",
        "accepts",
        "api",
        "traffic",
      ]);
    });

    it("gives the zero vector for a text with no tokens", () => {
      expect(hashVector("").every((value) => value === 0)).toBe(true);
      expect(hashVector("!!! ...").every((value) => value === 0)).toBe(true);
    });

    it("gives the same vector for the same text, every time", () => {
      expect(hashVector("Atlas accepts API traffic.")).toEqual(
        hashVector("Atlas accepts API traffic."),
      );
    });
  });
});

describe("the shared parity fixture the Python side also reads", () => {
  const fixture = JSON.parse(
    readFileSync(new URL("../parity.json", import.meta.url), "utf8"),
  ) as {
    embedding: {
      text: string;
      corpusId: string;
      dimensions: number;
      vector: number[];
    };
    retrieval: {
      queries: { ranked: string[]; relevant: string[] }[];
      recallAtK: number;
      meanReciprocalRank: number;
      ndcg: number;
      query: {
        text: string;
        corpusQuestionId: string;
        relevantDocIds: string[];
        k: number;
        ranked: { id: string; score: number }[];
        recallAtK: number;
        meanReciprocalRank: number;
        ndcg: number;
      };
    };
  };

  it("embeds the parity text to the same vector, exactly", () => {
    const vector = embed(fixture.embedding.text);
    expect(vector).toEqual(fixture.embedding.vector);
    expect(vector).toHaveLength(fixture.embedding.dimensions);
    // And it is the vector the shipped corpus holds for that text.
    const corpus = loadCorpus();
    const question = corpus.questions.find(
      (entry) => entry.id === fixture.embedding.corpusId,
    );
    expect(question?.vector).toEqual(fixture.embedding.vector);
  });

  it("ranks the parity query the way the fixture says", () => {
    const index = buildCorpusIndex();
    const results = retrieve(embed(fixture.retrieval.query.text), index, {
      k: fixture.retrieval.query.k,
    });
    expect(results.map((result) => result.id)).toEqual(
      fixture.retrieval.query.ranked.map((entry) => entry.id),
    );
    results.forEach((result, index_) => {
      expect(result.score).toBeCloseTo(
        fixture.retrieval.query.ranked[index_]?.score ?? 0,
        12,
      );
    });
  });

  it("scores the parity queries the way the fixture says", () => {
    expect(recallAtK(fixture.retrieval.queries, 3)).toBe(
      fixture.retrieval.recallAtK,
    );
    expect(meanReciprocalRank(fixture.retrieval.queries)).toBe(
      fixture.retrieval.meanReciprocalRank,
    );
    expect(ndcg(fixture.retrieval.queries)).toBe(fixture.retrieval.ndcg);
  });
});

describe("anomalyScore", () => {
  it("never flags a vector identical to the centroid", () => {
    const result = anomalyScore([1, 0, 0], [1, 0, 0], 0.1);
    expect(result.distance).toBeCloseTo(0, 12);
    expect(result.isAnomaly).toBe(false);
  });

  it("flags a vector at a right angle to the centroid", () => {
    const result = anomalyScore([0, 1, 0], [1, 0, 0], 0.5);
    expect(result.distance).toBeCloseTo(1, 12);
    expect(result.isAnomaly).toBe(true);
  });

  it("does not flag a distance exactly at the threshold", () => {
    const result = anomalyScore([0, 1], [1, 0], 1.0);
    expect(result.distance).toBeCloseTo(1, 12);
    expect(result.isAnomaly).toBe(false);
  });

  it("rejects a non-numeric threshold", () => {
    // @ts-expect-error -- deliberately wrong type, to prove the runtime check
    expect(() => anomalyScore([1, 0], [1, 0], "0.5")).toThrow(TypeError);
  });
});

describe("centroid", () => {
  it("is the vector itself for a single vector", () => {
    expect(centroid([[1, 2, 3]])).toEqual([1, 2, 3]);
  });

  it("is the dimension-by-dimension mean", () => {
    const result = centroid([
      [0, 0],
      [2, 4],
      [4, 8],
    ]);
    expect(result[0]).toBeCloseTo(2, 12);
    expect(result[1]).toBeCloseTo(4, 12);
  });

  it("throws on an empty list of vectors", () => {
    expect(() => centroid([])).toThrow(TypeError);
  });
});
