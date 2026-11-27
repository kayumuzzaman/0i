import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

const schema = [
  {
    tableName: "incidents",
    columns: [
      { name: "id", type: "TEXT" },
      { name: "severity", type: "TEXT" },
      { name: "duration_minutes", type: "INTEGER" },
    ],
  },
];

const context = {
  dataFreshness: "2026-01-15T00:00:00Z",
  columnDescriptions: {
    severity: "SEV-1 represents major outage, SEV-2 service degradation",
  },
  businessRules: ["Critical incidents are SEV-1 and SEV-2 only"],
};

function seedDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE incidents (id TEXT, severity TEXT, duration_minutes INTEGER)",
  );
  const insert = db.prepare(
    "INSERT INTO incidents (id, severity, duration_minutes) VALUES (?, ?, ?)",
  );
  insert.run("INC-1", "SEV-1", 40);
  insert.run("INC-2", "SEV-2", 20);
  insert.run("INC-3", "SEV-3", 10);
  return db;
}

/** A recorded provider: the SQL it returns depends on the prompt it receives. */
function recordedProvider(): Exercise.RecordedSqlProvider & {
  prompts: string[];
} {
  const prompts: string[] = [];
  return {
    prompts,
    translate(prompt: string): string {
      prompts.push(prompt);
      return prompt.includes("Critical incidents are SEV-1 and SEV-2 only")
        ? "SELECT COUNT(*) AS total FROM incidents WHERE severity IN ('SEV-1','SEV-2')"
        : "SELECT COUNT(*) AS total FROM incidents";
    },
  };
}

describe("Exercise 16.3: measured text-to-SQL accuracy", () => {
  const cases: Exercise.SqlCase[] = [
    {
      question: "How many critical incidents occurred?",
      expectedRows: [{ total: 2 }],
    },
  ];

  it("builds a prompt carrying schema and domain context", () => {
    const prompt = ex.buildContextEnhancedPrompt(
      cases[0].question,
      schema,
      context,
    );
    expect(prompt).toContain("Table incidents");
    expect(prompt).toContain("Data Freshness: 2026-01-15T00:00:00Z");
    expect(prompt).toContain("Critical incidents are SEV-1 and SEV-2 only");
    expect(prompt).toContain(cases[0].question);
  });

  it("measures accuracy by executing SQL rows, not matching SQL text", () => {
    const db = seedDb();
    const provider = recordedProvider();

    // Without the context rule, the recorded query counts all three incidents.
    const naive = ex.evaluateSqlAccuracy(cases, provider, db, schema);
    expect(naive.accuracy).toBe(0);
    expect(naive.cases[0].rows).toEqual([{ total: 3 }]);

    // With context, the provider sees the rule and emits a filtered query.
    const withContext = ex.evaluateSqlAccuracy(
      cases,
      provider,
      db,
      schema,
      context,
    );
    expect(withContext.accuracy).toBe(1);
    expect(withContext.cases[0].rows).toEqual(cases[0].expectedRows);
    expect(provider.prompts[1]).toContain("SEV-1 and SEV-2 only");
  });

  it("a wrong expected result set scores zero (mutation of the measurement)", () => {
    const db = seedDb();
    const wrongCases = [
      { question: cases[0].question, expectedRows: [{ total: 99 }] },
    ];
    const report = ex.evaluateSqlAccuracy(
      wrongCases,
      recordedProvider(),
      db,
      schema,
      context,
    );
    // The same correct SQL now scores zero because the measured rows differ.
    expect(report.cases[0].sql).toContain("SEV-1");
    expect(report.accuracy).toBe(0);
  });
});
