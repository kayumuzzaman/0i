import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { documents, QUERIES } from "../corpus.ts";
import { buildHnsw, hnswSearch, searchHnsw } from "../hnsw.ts";
import {
  CONTAINER,
  psqlEscapeLiteral,
  resolveContainer,
  resolveContainerAsync,
  runPsql,
  vectorLiteral,
} from "../postgres.ts";
import { embed, loadCorpus } from "../retrieval.ts";
import type * as Solution from "../solution/index.ts";

const {
  DIMENSIONS,
  PGVectorStore,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  pgvectorQuery,
  pgvectorSchema,
  searchIndex,
} = await load<typeof Solution>("index");

/**
 * The corpus the lab searches: 40 documents, each with the shared layer's
 * own hashed vector (see `code/shared/retrieval/corpus.json`).
 */
const DOCUMENTS = documents();

/** A small index, so the expected answers can be written out by hand. */
const VECTORS = [
  [1, 0],
  [0.9, 0.1],
  [0, 1],
  [-1, 0],
];
const IDS = ["a", "b", "c", "d"];

describe("checkpoint 1: the lab works offline, with the recordings only", () => {
  it("builds an index and searches it without any network or key", () => {
    const index = buildIndex(VECTORS, IDS);
    expect(index.ids).toEqual(IDS);
    expect(index.vectors).toHaveLength(4);

    const results = searchIndex(index, [1, 0], 2);
    expect(results.map((result) => result.id)).toEqual(["a", "b"]);
    expect(results[0]?.score).toBeCloseTo(1, 10);
    // "b" is [0.9, 0.1], so its cosine similarity is 0.9 / sqrt(0.82).
    expect(results[1]?.score).toBeCloseTo(0.9 / Math.sqrt(0.82), 10);
  });

  it("keeps copies, so a later change to the caller's arrays changes nothing", () => {
    const vectors = [
      [1, 0],
      [0, 1],
    ];
    const ids = ["a", "b"];
    const index = buildIndex(vectors, ids);
    vectors[0] = [0, 0];
    ids[0] = "changed";
    expect(index.ids).toEqual(["a", "b"]);
    expect(index.vectors[0]).toEqual([1, 0]);
  });

  it("refuses an index whose ids and vectors disagree", () => {
    expect(() => buildIndex([[1, 0]], ["a", "b"])).toThrow(RangeError);
  });

  it("refuses a k below 1", () => {
    const index = buildIndex(VECTORS, IDS);
    expect(() => searchIndex(index, [1, 0], -1)).toThrow(RangeError);
    expect(() => searchIndex(index, [1, 0], 0)).toThrow(RangeError);
  });
});

describe("checkpoint 2: the search returns the nearest neighbours", () => {
  it("ranks the corpus's own questions by the labelled answer", () => {
    const index = buildCorpusIndex();
    for (const question of QUERIES) {
      // `embed` finds the question's own shipped vector by an exact text
      // match, the same lookup a real caller would make.
      const results = searchIndex(index, embed(question.text), 1);
      expect(results[0]?.id, question.id).toBe(question.expected);
    }
  });

  it("returns exactly as many results as the index holds, when k is larger", () => {
    const index = buildIndex(
      DOCUMENTS.map((document) => document.vector),
      DOCUMENTS.map((document) => document.id),
    );
    const results = searchIndex(index, embed(QUERIES[0]?.text ?? ""), 100);
    expect(results).toHaveLength(40);
  });

  it("keeps the index's order when two documents score the same", () => {
    const index = buildIndex(
      [
        [1, 0],
        [1, 0],
      ],
      ["first", "second"],
    );
    const results = searchIndex(index, [1, 0], 2);
    expect(results.map((result) => result.id)).toEqual(["first", "second"]);
  });
});

describe("checkpoint 3: the filter narrows the results", () => {
  it("keeps only the documents the reader's groups allow", () => {
    const index = buildCorpusIndex();
    const query = embed(QUERIES[0]?.text ?? "");
    const all = searchIndex(index, query, 40);
    const allowed = searchIndex(index, query, 40, (entry) =>
      (entry.accessGroups ?? []).includes("finance"),
    );
    expect(allowed.length).toBeLessThan(all.length);
    for (const result of allowed) {
      const document = DOCUMENTS.find(
        (candidate) => candidate.id === result.id,
      );
      expect(document?.accessGroups).toContain("finance");
    }
    // Every document the filter rejected is absent, not merely ranked lower.
    const allowedIds = new Set(allowed.map((result) => result.id));
    for (const result of all) {
      const document = DOCUMENTS.find(
        (candidate) => candidate.id === result.id,
      );
      if (!document?.accessGroups.includes("finance")) {
        expect(allowedIds.has(result.id)).toBe(false);
      }
    }
  });

  it("never scores a document the filter rejects", () => {
    const index = buildCorpusIndex();
    const seen: string[] = [];
    searchIndex(index, embed(QUERIES[0]?.text ?? ""), 40, (entry) => {
      seen.push(entry.id);
      return (entry.accessGroups ?? []).includes("security");
    });
    // The filter is called once per candidate, and the score is only computed
    // for the candidates it keeps. The dataset's one non-retrievable document
    // is excluded before the caller's filter runs: 39, not the corpus's 40.
    expect(seen).toHaveLength(39);
    expect(seen).not.toContain("KES-DOC-025");
  });

  it("denies a document with no recorded tenant or access groups", () => {
    const candidates = [
      {
        id: "KES-DOC-001",
        score: 0.9,
        tenantId: "kestrel-platform",
        accessGroups: ["engineering"],
      },
      { id: "KES-DOC-999", score: 0.5 },
    ];
    // A caller tenant is required: with no tenant to check, the shared filter
    // fails closed rather than applying the group rule across tenants.
    const options = { tenantId: "kestrel-platform" };
    const kept = applyAccessFilter(candidates, ["engineering"], options);
    expect(kept.map((candidate) => candidate.id)).toEqual(["KES-DOC-001"]);
    expect(applyAccessFilter(candidates, [], options)).toEqual([]);
    expect(applyAccessFilter(candidates, ["engineering"])).toEqual([]);
  });
});

describe("the Postgres container is found wherever the book is checked out", () => {
  it("prefers the container named in the environment", () => {
    expect(resolveContainer({ KESTREL_PG_CONTAINER: "my-postgres-1" })).toBe(
      "my-postgres-1",
    );
  });

  it("falls back to discovery, and never to a hard-coded worktree name", () => {
    const resolved = resolveContainer({});
    expect(resolved).not.toBe("");
    expect(resolved).not.toContain("m5-ch13");
    // The default has to name the container Compose starts in the book's own
    // checkout, and it has to end in the service name Compose gives it.
    expect(resolved.endsWith("-postgres-1")).toBe(true);
  });

  it("uses the discovered container when nothing is set in the environment", () => {
    expect(CONTAINER).toBe(resolveContainer(process.env));
  });

  it("reports a container it could not find, rather than guessing", async () => {
    const missing = await resolveContainerAsync({ KESTREL_PG_CONTAINER: "" });
    expect(missing === null || missing.endsWith("-postgres-1")).toBe(true);
  });
});

describe("checkpoint 4: pgvector agrees with the in-process search", () => {
  it("produces the same top-k as the exact search", async (ctx) => {
    const probe = await runPsql("SELECT 1 AS ok;");
    if (probe.code !== 0) {
      // The skip is visible: the reason is printed and the test is reported
      // as skipped, never as a silent pass.
      console.warn(
        "SKIPPED: no local Postgres. Run `make up` in the repository root, then re-run this suite.",
      );
      ctx.skip();
      return;
    }

    // Create the table and load the corpus into it.
    const schema = await runPsql(pgvectorSchema());
    expect(schema.code).toBe(0);
    expect(schema.stderr).not.toContain("ERROR");

    const index = buildCorpusIndex();

    // The dataset marks one document as not retrievable. The in-process search
    // skips it, so it must not reach the table: a SQL search would return it.
    const quarantined = DOCUMENTS.filter((d) => !d.defaultRetrievable);
    expect(quarantined.map((d) => d.id)).toEqual(["KES-DOC-025"]);

    const rows: string[] = [];
    for (const document of DOCUMENTS) {
      if (!document.defaultRetrievable) continue;
      rows.push(
        [
          psqlEscapeLiteral(document.id),
          psqlEscapeLiteral(document.title),
          psqlEscapeLiteral(document.text),
          `'${vectorLiteral(document.vector)}'`,
          `'{${document.accessGroups.join(",")}}'`,
          psqlEscapeLiteral(document.tenantId),
        ].join(", "),
      );
    }
    const inserted = await runPsql(
      `INSERT INTO kestrel_ch13_documents (id, title, body, embedding, access_groups, tenant_id)
       VALUES ${rows.map((row) => `(${row})`).join(", ")}
       ON CONFLICT (id) DO UPDATE SET embedding = EXCLUDED.embedding,
         access_groups = EXCLUDED.access_groups;`,
    );
    expect(inserted.code).toBe(0);
    expect(inserted.stderr).not.toContain("ERROR");
    // A table from an earlier run may still hold it.
    const removed = await runPsql(
      `DELETE FROM kestrel_ch13_documents WHERE id IN (${quarantined
        .map((d) => psqlEscapeLiteral(d.id))
        .join(", ")});`,
    );
    expect(removed.code).toBe(0);
    expect(removed.stderr).not.toContain("ERROR");

    for (const question of QUERIES) {
      const query = embed(question.text);
      const inProcess = searchIndex(
        index,
        query,
        3,
        (entry) =>
          entry.tenantId === question.tenantId &&
          (entry.accessGroups ?? []).some((group) =>
            question.groups.includes(group),
          ),
      );
      const sql = await runPsql(
        `SELECT id, 1 - (embedding <=> '${vectorLiteral(query)}'::vector) AS score
         FROM kestrel_ch13_documents
         WHERE tenant_id = '${question.tenantId}'
           AND access_groups && '{${question.groups.join(",")}}'::text[]
         ORDER BY embedding <=> '${vectorLiteral(query)}'::vector
         LIMIT 3;`,
      );
      expect(sql.code).toBe(0);
      expect(sql.stderr).not.toContain("ERROR");
      const fromSql = sql.rows.map((row) => String(row.id));
      const fromProcess = inProcess.map((result) => result.id);
      expect(fromSql, question.id).toEqual(fromProcess);

      // A cross-tenant reader must get nothing, even with the same groups.
      const crossed = await runPsql(
        `SELECT id
         FROM kestrel_ch13_documents
         WHERE tenant_id = 'not-a-kestrel-tenant'
           AND access_groups && '{${question.groups.join(",")}}'::text[]
         ORDER BY embedding <=> '${vectorLiteral(query)}'::vector
         LIMIT 3;`,
      );
      expect(crossed.code).toBe(0);
      expect(
        crossed.rows.map((row) => String(row.id)),
        question.id,
      ).toEqual([]);
    }
  });

  it("returns the SQL it promises, with placeholders and no interpolated value", () => {
    const sql = pgvectorQuery();
    expect(sql).toContain("$1::vector");
    expect(sql).toContain("$2::text[]");
    expect(sql).toContain("$3::text");
    expect(sql).toContain("$4");
    expect(sql).toContain(
      "tenant_id = $3::text AND access_groups && $2::text[]",
    );
    expect(sql).toContain("ORDER BY embedding <=> $1::vector");
    expect(sql).toContain("1 - (embedding <=> $1::vector) AS score");
  });

  it("refuses a tenantless query instead of matching every tenant", () => {
    expect(
      () =>
        new PGVectorStore({
          run: async () => [],
          embed: () => [1, 0],
          groups: ["engineering"],
          tenantId: "",
        }),
    ).toThrow(RangeError);
  });

  it("creates the extension, the table and an HNSW index over the cosine operator class", () => {
    const sql = pgvectorSchema();
    expect(sql).toContain("CREATE EXTENSION IF NOT EXISTS vector;");
    expect(sql).toContain("kestrel_ch13_documents");
    expect(sql).toContain(`embedding vector(${DIMENSIONS}) NOT NULL`);
    expect(sql).toContain("access_groups text[] NOT NULL");
    expect(sql).toContain("tenant_id text NOT NULL");
    expect(sql).toContain("USING hnsw (embedding vector_cosine_ops)");
  });
});

describe("the LangChain vector store", () => {
  it("runs the SQL and returns the documents with their scores", async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const store = new PGVectorStore({
      run: async (sql, params) => {
        calls.push({ sql, params });
        return [
          { id: "KES-DOC-001", title: "T", body: "B", score: 0.91 },
          { id: "KES-DOC-002", title: "T2", body: "B2", score: 0.42 },
        ];
      },
      embed: (text) => (text === "hello" ? [1, 0] : [0, 1]),
      groups: ["engineering"],
      tenantId: "kestrel-platform",
    });

    const results = await store.similaritySearchWithScore("hello", 2);
    expect(results.map(([document]) => document.id)).toEqual([
      "KES-DOC-001",
      "KES-DOC-002",
    ]);
    expect(results.map(([, score]) => score)).toEqual([0.91, 0.42]);

    // The query vector, the groups and the count travel as parameters.
    expect(calls).toHaveLength(1);
    expect(calls[0]?.sql).toContain("$1::vector");
    expect(calls[0]?.sql).toContain("tenant_id = $3::text");
    // The tenant travels as a parameter, never interpolated into the SQL.
    expect(calls[0]?.params).toEqual([
      "[1,0]",
      ["engineering"],
      "kestrel-platform",
      2,
    ]);
  });

  it("never returns another tenant's row, even with the same groups", async () => {
    // A recording of what pgvector does with the tenant bound: the tenant
    // clause excludes the commerce row that shares the reader's groups.
    const rows = [
      {
        id: "KES-DOC-001",
        tenant_id: "kestrel-platform",
        groups: ["engineering"],
      },
      {
        id: "KES-DOC-026",
        tenant_id: "kestrel-commerce",
        groups: ["engineering"],
      },
    ];
    const store = new PGVectorStore({
      run: async (sql, params) => {
        const tenant = params[2];
        const groups = params[1] as string[];
        const tenantScoped = sql.includes("tenant_id = $3::text");
        return rows.filter(
          (row) =>
            (!tenantScoped || row.tenant_id === tenant) &&
            row.groups.some((group) => groups.includes(group)),
        );
      },
      embed: () => [1, 0],
      groups: ["engineering"],
      tenantId: "kestrel-platform",
    });
    const results = await store.similaritySearchVectorWithScore([1, 0], 10);
    expect(results.map(([document]) => document.id)).toEqual(["KES-DOC-001"]);
  });

  it("returns the documents alone from similaritySearch", async () => {
    const store = new PGVectorStore({
      run: async () => [
        { id: "KES-DOC-001", title: "T", body: "B", score: 0.5 },
      ],
      embed: () => [1, 0],
      tenantId: "kestrel-platform",
    });
    const results = await store.similaritySearch("hello", 1);
    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe("KES-DOC-001");
  });
});

describe("the HNSW index agrees with the exact search", () => {
  it("returns the same neighbours on the shipped corpus", () => {
    const index = buildCorpusIndex();
    // The graph still draws all 40 documents for the chapter's walk, but the
    // search skips the one the dataset marks non-retrievable. Compare the two
    // searches over the same 39 retrievable documents.
    const flags = index.retrievable ?? index.ids.map(() => true);
    const ids = index.ids.filter((_, i) => flags[i] !== false);
    const vectors = index.vectors.filter((_, i) => flags[i] !== false);
    const graph = buildHnsw(vectors, ids);
    for (const question of loadCorpus().questions) {
      expect(
        hnswSearch(graph, question.vector, 5).map((hit) => hit.id),
        question.id,
      ).toEqual(searchIndex(index, question.vector, 5).map((hit) => hit.id));
    }
  });

  it("walks the layers from the top down", () => {
    const index = buildCorpusIndex();
    const graph = buildHnsw(index.vectors, index.ids);
    const trace = searchHnsw(graph, index.vectors[0] as number[], 5);
    const layers = trace.steps.map((step) => step.layer);
    expect(layers.length).toBeGreaterThan(1);
    // The steps come from the top layer down.
    for (let i = 1; i < layers.length; i += 1) {
      expect(layers[i]).toBeLessThan(layers[i - 1] as number);
    }
    // Every step names the layer it happened on and the documents it looked
    // at, and the visited set never repeats a document.
    for (const step of trace.steps) {
      expect(step.visited.length).toBeGreaterThan(0);
      expect(new Set(step.visited).size).toBe(step.visited.length);
      for (const id of step.visited) expect(index.ids).toContain(id);
    }
  });
});
