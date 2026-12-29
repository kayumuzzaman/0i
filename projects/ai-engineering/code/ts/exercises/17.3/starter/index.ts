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

/** The sample data and recorded replies, given: the tests read them from this file, so leave them as they are. */
export const SAMPLE_INCIDENTS: readonly IncidentRecord[] = [
  {
    id: "KES-INC-001",
    title: "Webhook delivery failure outage",
    severity: "SEV1",
    service: "relay-service",
    summary:
      "Outgoing webhook deliveries timed out across all customer endpoints.",
    mitigation: "Scaled Relay workers and flushed dead-letter queue.",
    durationMinutes: 45,
  },
  {
    id: "KES-INC-002",
    title: "Document index ingestion latency",
    severity: "SEV3",
    service: "finch-service",
    summary: "Finch document index updates delayed by 15 minutes.",
    mitigation: "Restarted vector ingestion batch pipeline.",
    durationMinutes: 30,
  },
  {
    id: "KES-INC-003",
    title: "Postgres replica deadlock under heavy read spike",
    severity: "SEV2",
    service: "billing-db",
    summary: "Read queries stalled on billing accounts replica.",
    mitigation: "Killed long-running lock query and added read replica.",
    durationMinutes: 60,
  },
  {
    id: "KES-INC-004",
    title: "SSO certificate expiration warning",
    severity: "SEV3",
    service: "auth-service",
    summary: "Identity cert nearing expiry within 48 hours.",
    mitigation: "Rotated SAML certificate with zero customer downtime.",
    durationMinutes: 20,
  },
  {
    id: "KES-INC-005",
    title: "Ingress gateway HTTP 504 gateway timeout",
    severity: "SEV1",
    service: "api-gateway",
    summary: "Public API returning 504 errors for 12% of traffic.",
    mitigation: "Enabled circuit breaker and scaled gateway pods.",
    durationMinutes: 25,
  },
];
export const RECORDED_CHUNKS: Readonly<Record<string, RecordedChunk>> = {
  "KES-INC-001|KES-INC-002|KES-INC-003": {
    servicesAffected: ["billing-db", "finch-service", "relay-service"],
    totalDowntimeMinutes: 135,
    criticalIncidentIds: ["KES-INC-001", "KES-INC-003"],
    keyHeadlines: [
      "[KES-INC-001] SEV1 (relay-service): Webhook delivery failure outage - Scaled Relay workers and flushed dead-letter queue.",
      "[KES-INC-002] SEV3 (finch-service): Document index ingestion latency - Restarted vector ingestion batch pipeline.",
      "[KES-INC-003] SEV2 (billing-db): Postgres replica deadlock under heavy read spike - Killed long-running lock query and added read replica.",
    ],
    summaryText:
      "Chunk 1: 3 incidents affecting billing-db, finch-service, relay-service. Total duration: 135m. Critical incidents: KES-INC-001, KES-INC-003.",
  },
  "KES-INC-004|KES-INC-005": {
    servicesAffected: ["api-gateway", "auth-service"],
    totalDowntimeMinutes: 45,
    criticalIncidentIds: ["KES-INC-005"],
    keyHeadlines: [
      "[KES-INC-004] SEV3 (auth-service): SSO certificate expiration warning - Rotated SAML certificate with zero customer downtime.",
      "[KES-INC-005] SEV1 (api-gateway): Ingress gateway HTTP 504 gateway timeout - Enabled circuit breaker and scaled gateway pods.",
    ],
    summaryText:
      "Chunk 2: 2 incidents affecting api-gateway, auth-service. Total duration: 45m. Critical incidents: KES-INC-005.",
  },
  "KES-INC-001|KES-INC-002": {
    servicesAffected: ["finch-service", "relay-service"],
    totalDowntimeMinutes: 75,
    criticalIncidentIds: ["KES-INC-001"],
    keyHeadlines: [
      "[KES-INC-001] SEV1 (relay-service): Webhook delivery failure outage - Scaled Relay workers and flushed dead-letter queue.",
      "[KES-INC-002] SEV3 (finch-service): Document index ingestion latency - Restarted vector ingestion batch pipeline.",
    ],
    summaryText:
      "Chunk 1: 2 incidents affecting finch-service, relay-service. Total duration: 75m. Critical incidents: KES-INC-001.",
  },
  "KES-INC-003|KES-INC-004": {
    servicesAffected: ["auth-service", "billing-db"],
    totalDowntimeMinutes: 80,
    criticalIncidentIds: ["KES-INC-003"],
    keyHeadlines: [
      "[KES-INC-003] SEV2 (billing-db): Postgres replica deadlock under heavy read spike - Killed long-running lock query and added read replica.",
      "[KES-INC-004] SEV3 (auth-service): SSO certificate expiration warning - Rotated SAML certificate with zero customer downtime.",
    ],
    summaryText:
      "Chunk 2: 2 incidents affecting auth-service, billing-db. Total duration: 80m. Critical incidents: KES-INC-003.",
  },
  "KES-INC-005": {
    servicesAffected: ["api-gateway"],
    totalDowntimeMinutes: 25,
    criticalIncidentIds: ["KES-INC-005"],
    keyHeadlines: [
      "[KES-INC-005] SEV1 (api-gateway): Ingress gateway HTTP 504 gateway timeout - Enabled circuit breaker and scaled gateway pods.",
    ],
    summaryText:
      "Chunk 3: 1 incident affecting api-gateway. Total duration: 25m. Critical incidents: KES-INC-005.",
  },
};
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
