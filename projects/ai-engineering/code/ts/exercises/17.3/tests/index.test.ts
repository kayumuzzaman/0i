/** Exercise 17.3: map/reduce decisions come from recorded items. */

import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const target = await load<typeof Index>("index");
const incidents = target.SAMPLE_INCIDENTS;

describe("Exercise 17.3: recorded hierarchical map-reduce", () => {
  it("maps a chunk from its recorded summary", async () => {
    const provider = target.createRecordedMapReduceProvider();
    const chunk = incidents.slice(0, 3);
    const summary = await target.mapSummarizeChunk(chunk, 1, provider);
    const recorded =
      target.RECORDED_CHUNKS[chunk.map((item) => item.id).join("|")];
    expect(provider.calls).toContain(
      `map:${chunk.map((item) => item.id).join("|")}`,
    );
    expect(summary.chunkIndex).toBe(1);
    expect(summary.incidentCount).toBe(3);
    expect(summary.totalDowntimeMinutes).toBe(recorded.totalDowntimeMinutes);
    expect(summary.servicesAffected).toEqual(recorded.servicesAffected);
    expect(summary.criticalIncidentIds).toEqual(recorded.criticalIncidentIds);
    expect(summary.keyHeadlines).toHaveLength(3);
  });

  it("reduces recorded chunk summaries into an executive report", async () => {
    const provider = target.createRecordedMapReduceProvider();
    const chunk1 = await target.mapSummarizeChunk(
      incidents.slice(0, 3),
      1,
      provider,
    );
    const chunk2 = await target.mapSummarizeChunk(
      incidents.slice(3, 5),
      2,
      provider,
    );
    const execSummary = await target.reduceSummaries(
      [chunk1, chunk2],
      incidents,
      provider,
    );
    expect(provider.calls).toContain("reduce");
    expect(execSummary.totalIncidents).toBe(5);
    expect(execSummary.totalDowntimeMinutes).toBe(180);
    expect(execSummary.criticalIncidentsCount).toBe(3);
    expect(execSummary.affectedServices).toContain("api-gateway");
    expect(execSummary.affectedServices).toContain("relay-service");
    expect(execSummary.coverageScore).toBe(1);
    expect(execSummary.executiveReport).toContain(
      target.RECORDED_NARRATIVE.headline,
    );
    expect(execSummary.executiveReport).toContain(
      target.RECORDED_NARRATIVE.findingsHeading,
    );
  });

  it("measures coverage of the reported critical incidents", async () => {
    const result = await target.hierarchicalMapReduce(incidents, 2);
    expect(result.chunkSummaries).toHaveLength(3);
    expect(result.executiveSummary.totalIncidents).toBe(5);
    expect(result.executiveSummary.coverageScore).toBeGreaterThanOrEqual(0.99);
    const judged = target.evaluateSummaryCoverage(
      result.executiveSummary,
      incidents,
    );
    expect(judged.coverageScore).toBe(1);
    expect(judged.missingCriticalIds).toHaveLength(0);
  });

  it("rejects non-positive chunk sizes", async () => {
    await expect(target.hierarchicalMapReduce(incidents, 0)).rejects.toThrow(
      RangeError,
    );
  });

  it("MUTATION: dropping a recorded critical id lowers measured coverage", async () => {
    const original = target.RECORDED_CHUNKS["KES-INC-005"];
    const mutated = { ...original, criticalIncidentIds: [] as string[] };
    const provider = target.createRecordedMapReduceProvider({
      ...target.RECORDED_CHUNKS,
      "KES-INC-005": mutated,
    });
    const result = await target.hierarchicalMapReduce(incidents, 2, provider);
    expect(result.executiveSummary.coverageScore).toBeLessThan(1);
    expect(result.executiveSummary.criticalIncidentsCount).toBe(2);
  });

  it("fails closed for an unrecorded chunk", async () => {
    const unknown: Index.IncidentRecord[] = [
      { ...incidents[0], id: "KES-INC-999" },
    ];
    await expect(target.mapSummarizeChunk(unknown, 1)).rejects.toThrow(
      /No recorded chunk summary/,
    );
  });
});
