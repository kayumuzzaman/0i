/**
 * Exercise 17.3: hierarchical map-reduce with recorded map/reduce decisions.
 *
 * The map stage's chunk summaries and the reduce stage's report narrative are
 * recorded items returned through the shared agent provider, keyed by the
 * incident ids they cover. Aggregation and coverage are real arithmetic on
 * those recorded values; no keyword rule invents a summary.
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

/** The incidents supplied to this exercise (not a held-out Kestrel split). */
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

/** Recorded map decisions, keyed by the exact ids in the chunk. */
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
  const recorded = await provider.map(incidents.map((incident) => incident.id));
  return {
    chunkIndex,
    incidentCount: incidents.length,
    servicesAffected: [...recorded.servicesAffected],
    totalDowntimeMinutes: recorded.totalDowntimeMinutes,
    criticalIncidentIds: [...recorded.criticalIncidentIds],
    keyHeadlines: [...recorded.keyHeadlines],
    summaryText: recorded.summaryText,
  };
}

export async function reduceSummaries(
  chunkSummaries: readonly ChunkSummary[],
  originalIncidents: readonly IncidentRecord[],
  provider: RecordedMapReduceProvider = createRecordedMapReduceProvider(),
): Promise<ExecutiveSummary> {
  const totalIncidents = chunkSummaries.reduce(
    (sum, chunk) => sum + chunk.incidentCount,
    0,
  );
  const totalDowntimeMinutes = chunkSummaries.reduce(
    (sum, chunk) => sum + chunk.totalDowntimeMinutes,
    0,
  );
  const services = new Set<string>();
  const criticalIds = new Set<string>();
  for (const chunk of chunkSummaries) {
    for (const service of chunk.servicesAffected) services.add(service);
    for (const id of chunk.criticalIncidentIds) criticalIds.add(id);
  }
  const originalCritical = originalIncidents.filter(
    (incident) => incident.severity === "SEV1" || incident.severity === "SEV2",
  );
  const preserved = originalCritical.filter((incident) =>
    criticalIds.has(incident.id),
  ).length;
  const coverageScore =
    originalCritical.length > 0
      ? Number((preserved / originalCritical.length).toFixed(4))
      : 1.0;
  const narrative = await provider.reduce();
  const executiveReport = [
    narrative.headline,
    `Total Incidents: ${totalIncidents} | Total Impact Duration: ${totalDowntimeMinutes} minutes`,
    `Critical Outages (SEV1/SEV2): ${criticalIds.size}`,
    `Impacted Services: ${[...services].sort().join(", ")}`,
    "",
    narrative.findingsHeading,
    ...chunkSummaries.flatMap((chunk) =>
      chunk.keyHeadlines.map((headline) => `- ${headline}`),
    ),
  ].join("\n");

  return {
    totalIncidents,
    totalDowntimeMinutes,
    criticalIncidentsCount: criticalIds.size,
    affectedServices: [...services].sort(),
    executiveReport,
    coverageScore,
  };
}

export async function hierarchicalMapReduce(
  incidents: readonly IncidentRecord[],
  chunkSize = 3,
  provider: RecordedMapReduceProvider = createRecordedMapReduceProvider(),
): Promise<HierarchicalResult> {
  if (chunkSize <= 0) throw new RangeError("chunkSize must be greater than 0");
  const chunks: IncidentRecord[][] = [];
  for (let i = 0; i < incidents.length; i += chunkSize) {
    chunks.push(incidents.slice(i, i + chunkSize));
  }
  const chunkSummaries = await Promise.all(
    chunks.map((chunk, index) => mapSummarizeChunk(chunk, index + 1, provider)),
  );
  const executiveSummary = await reduceSummaries(
    chunkSummaries,
    incidents,
    provider,
  );
  return { chunkSummaries, executiveSummary };
}

/** Coverage is a real measurement against the source, not a model decision. */
export function evaluateSummaryCoverage(
  summary: ExecutiveSummary,
  originalIncidents: readonly IncidentRecord[],
): { coverageScore: number; missingCriticalIds: string[] } {
  const criticalOriginal = originalIncidents.filter(
    (incident) => incident.severity === "SEV1" || incident.severity === "SEV2",
  );
  const missing = criticalOriginal
    .filter((incident) => !summary.executiveReport.includes(incident.id))
    .map((incident) => incident.id);
  const preserved = criticalOriginal.length - missing.length;
  return {
    coverageScore:
      criticalOriginal.length > 0
        ? Number((preserved / criticalOriginal.length).toFixed(4))
        : 1.0,
    missingCriticalIds: missing,
  };
}
