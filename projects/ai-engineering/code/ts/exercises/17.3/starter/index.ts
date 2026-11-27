/**
 * Exercise 17.3 Starter: hierarchical map-reduce on a recorded seam.
 *
 * TODO: implement ``mapSummarizeChunk``, ``reduceSummaries``,
 * ``hierarchicalMapReduce`` and ``evaluateSummaryCoverage``. Map summaries and
 * the report narrative must come from ``RecordedMapReduceProvider``; totals and
 * coverage are real arithmetic on those recorded items.
 */

import { MockAgentProvider } from "../../../shared/agents/index.ts";

export interface IncidentRecord {
  id: string;
  title: string;
  severity: "SEV1" | "SEV2" | "SEV3";
  service: string;
  summary: string;
  mitigation: string;
  durationMinutes: number;
}
export interface ChunkSummary {
  chunkIndex: number;
  incidentCount: number;
  servicesAffected: string[];
  totalDowntimeMinutes: number;
  criticalIncidentIds: string[];
  keyHeadlines: string[];
  summaryText: string;
}
export interface ExecutiveSummary {
  totalIncidents: number;
  totalDowntimeMinutes: number;
  criticalIncidentsCount: number;
  affectedServices: string[];
  executiveReport: string;
  coverageScore: number;
}
export interface HierarchicalResult {
  chunkSummaries: ChunkSummary[];
  executiveSummary: ExecutiveSummary;
}
export interface RecordedChunk {
  servicesAffected: string[];
  totalDowntimeMinutes: number;
  criticalIncidentIds: string[];
  keyHeadlines: string[];
  summaryText: string;
}
export interface RecordedNarrative {
  headline: string;
  findingsHeading: string;
}

export const SAMPLE_INCIDENTS: readonly IncidentRecord[] = [];
export const RECORDED_CHUNKS: Readonly<Record<string, RecordedChunk>> = {};
export const RECORDED_NARRATIVE: Readonly<RecordedNarrative> = {
  headline: "# Executive Incident Review",
  findingsHeading: "## Key Findings & Remediations",
};

export class RecordedMapReduceProvider {
  public readonly calls: string[] = [];

  constructor(
    private readonly chunks: Readonly<
      Record<string, RecordedChunk>
    > = RECORDED_CHUNKS,
    private readonly narrative: Readonly<RecordedNarrative> = RECORDED_NARRATIVE,
  ) {}

  private async replay(key: string, fixture: unknown): Promise<string> {
    const response = await new MockAgentProvider([
      { role: "assistant", content: JSON.stringify(fixture) },
    ]).generateNext([{ role: "user", content: key }]);
    return response.content;
  }

  async map(ids: readonly string[]): Promise<RecordedChunk> {
    const key = ids.join("|");
    this.calls.push(`map:${key}`);
    const fixture = this.chunks[key];
    if (!fixture) throw new Error(`No recorded chunk summary for: ${key}`);
    return JSON.parse(await this.replay(key, fixture)) as RecordedChunk;
  }

  async reduce(): Promise<RecordedNarrative> {
    this.calls.push("reduce");
    return JSON.parse(
      await this.replay("reduce", this.narrative),
    ) as RecordedNarrative;
  }
}

export function createRecordedMapReduceProvider(
  chunks: Readonly<Record<string, RecordedChunk>> = RECORDED_CHUNKS,
  narrative: Readonly<RecordedNarrative> = RECORDED_NARRATIVE,
): RecordedMapReduceProvider {
  return new RecordedMapReduceProvider(chunks, narrative);
}

export async function mapSummarizeChunk(
  incidents: readonly IncidentRecord[],
  chunkIndex: number,
  provider: RecordedMapReduceProvider = createRecordedMapReduceProvider(),
): Promise<ChunkSummary> {
  void incidents;
  void chunkIndex;
  void provider;
  throw new Error("TODO: implement mapSummarizeChunk in Exercise 17.3");
}

export async function reduceSummaries(
  chunkSummaries: readonly ChunkSummary[],
  originalIncidents: readonly IncidentRecord[],
  provider: RecordedMapReduceProvider = createRecordedMapReduceProvider(),
): Promise<ExecutiveSummary> {
  void chunkSummaries;
  void originalIncidents;
  void provider;
  throw new Error("TODO: implement reduceSummaries in Exercise 17.3");
}

export async function hierarchicalMapReduce(
  incidents: readonly IncidentRecord[],
  chunkSize = 3,
  provider: RecordedMapReduceProvider = createRecordedMapReduceProvider(),
): Promise<HierarchicalResult> {
  void incidents;
  void chunkSize;
  void provider;
  throw new Error("TODO: implement hierarchicalMapReduce in Exercise 17.3");
}

export function evaluateSummaryCoverage(
  summary: ExecutiveSummary,
  originalIncidents: readonly IncidentRecord[],
): { coverageScore: number; missingCriticalIds: string[] } {
  void summary;
  void originalIncidents;
  throw new Error("TODO: implement evaluateSummaryCoverage in Exercise 17.3");
}
