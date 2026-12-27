import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { cosineSimilarity, embed } from "../../../shared/retrieval/index.ts";
import type * as Anomaly from "../solution/anomaly.ts";
import type * as Incidents from "../solution/incidents.ts";
import type * as Search from "../solution/search.ts";

const search = await load<typeof Search>("search");
const anomaly = await load<typeof Anomaly>("anomaly");
const incidents = await load<typeof Incidents>("incidents");

/**
 * Checkpoint 1: everything in this lab runs offline, from shipped data.
 *
 * No model is downloaded and no network call is made: `embed` is a lookup
 * over the corpus the shared retrieval layer ships, and the incidents come
 * from the committed CSV.
 */
it("works with recordings only", () => {
  const rows = incidents.loadIncidents();
  expect(rows.length).toBe(24);
  expect(rows.filter((row) => row.plantedAnomaly).length).toBe(3);
  const results = search.search("Which platform service delivers webhooks?");
  expect(results.length).toBe(5);
});

/**
 * Checkpoint 2: the real Kestrel question ranks its own answer first.
 *
 * This is the same hand-checkable query the shared layer's own parity
 * fixture records (`code/ts/shared/parity.json`, entry `retrieval.query`):
 * KES-QUESTION-001 is answered by KES-DOC-001, and the shared layer's exact
 * search ranks it first with a score of about 0.527.
 */
it("finds the relevant document", () => {
  const results = search.search("Which platform service delivers webhooks?", 5);
  expect(results.length).toBe(5);
  expect(results[0]?.id).toBe("KES-DOC-001");
  expect(results[0]?.score).toBeGreaterThan(results[1]?.score);
  for (let i = 1; i < results.length; i += 1) {
    expect(results[i - 1]?.score).toBeGreaterThanOrEqual(results[i]?.score);
  }

  // A query with no match in the corpus still works: embed hashes it with the
  // same function that made every stored vector, so the search never throws
  // on novel text.
  expect(search.search("completely unrelated nonsense text").length).toBe(5);

  expect(() => search.search("")).toThrow(/non-empty string/);
});

/**
 * Checkpoint 3: the TypeScript and Python tracks embed the same text to the
 * same vector, because both read the same shipped corpus file
 * (`code/shared/retrieval/corpus.json`) with the same lookup rule.
 *
 * This is exactly the embedding half of `code/{ts,py}/shared/parity.json`,
 * re-checked here from the lab's own call site rather than only from the
 * shared layer's own test suite.
 */
it("agrees with the Python runtime on the vector", () => {
  const fixturePath = new URL("../../../shared/parity.json", import.meta.url);
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8")).embedding as {
    text: string;
    vector: number[];
    dimensions: number;
  };
  const vector = embed(fixture.text);
  expect(vector).toEqual(fixture.vector);
  expect(vector.length).toBe(fixture.dimensions);
  expect(cosineSimilarity(vector, vector)).toBeCloseTo(1, 10);
});

/**
 * Checkpoint 4: the three incidents with `plantedAnomaly: true` are the ones
 * the detector flags, and the 21 ordinary incidents are not.
 */
it("flags the planted incidents", () => {
  const reports = anomaly.detectAnomalies(0.25);
  expect(reports.length).toBe(24);
  const flagged = new Set(reports.filter((r) => r.isAnomaly).map((r) => r.id));
  const planted = new Set(
    reports.filter((r) => r.plantedAnomaly).map((r) => r.id),
  );
  expect(flagged).toEqual(planted);
  expect(flagged).toEqual(
    new Set(["KES-INCIDENT-007", "KES-INCIDENT-018", "KES-INCIDENT-023"]),
  );
  for (const report of reports) {
    if (report.plantedAnomaly) {
      expect(report.distance).toBeGreaterThan(0.3);
    } else {
      expect(report.distance).toBeLessThan(0.1);
    }
  }
});
