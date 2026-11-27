/**
 * Exercise 17.1: confidence-based workflow routing on a recorded provider seam.
 *
 * The route and confidence are recorded items keyed by query id and returned
 * through the shared agent provider. There are no keyword tables or confidence
 * arithmetic: an unrecorded id fails closed. The confidence gate itself is
 * real, deterministic policy applied to the recorded value.
 */

import { MockAgentProvider } from "../../../shared/agents/index.ts";

export interface QueryItem {
  id: string;
  query: string;
}

export type RouteTarget =
  | "billing"
  | "security"
  | "infrastructure"
  | "human_triage";

export interface RoutingDecision {
  id: string;
  route: RouteTarget;
  confidence: number;
  routedTo: string;
  reasoning: string;
}

export interface BatchRoutingSummary {
  decisions: RoutingDecision[];
  total: number;
  automatedCount: number;
  escalatedCount: number;
  averageConfidence: number;
}

export interface RecordedRoute {
  route: Exclude<RouteTarget, "human_triage">;
  confidence: number;
  handler: string;
  matches: number;
}

export interface RecordedEscalation {
  handler: string;
  reason: string;
}

/** Recorded model decisions, keyed by the exact query id. */
export const RECORDED_ROUTES: Readonly<Record<string, RecordedRoute>> = {
  Q1: {
    route: "billing",
    confidence: 0.92,
    handler: "billing_handler",
    matches: 2,
  },
  Q2: {
    route: "security",
    confidence: 0.88,
    handler: "security_handler",
    matches: 2,
  },
  Q3: {
    route: "billing",
    confidence: 0.31,
    handler: "billing_handler",
    matches: 1,
  },
  Q4: {
    route: "infrastructure",
    confidence: 0.81,
    handler: "infrastructure_handler",
    matches: 1,
  },
  B1: {
    route: "billing",
    confidence: 0.91,
    handler: "billing_handler",
    matches: 2,
  },
  B2: {
    route: "security",
    confidence: 0.89,
    handler: "security_handler",
    matches: 2,
  },
  B3: {
    route: "infrastructure",
    confidence: 0.84,
    handler: "infrastructure_handler",
    matches: 2,
  },
  B4: {
    route: "billing",
    confidence: 0.2,
    handler: "billing_handler",
    matches: 0,
  },
};

export const RECORDED_ESCALATION: Readonly<RecordedEscalation> = {
  handler: "human_triage_queue",
  reason: "Escalated to human review.",
};

/** Typed seam: recorded items are returned through the shared provider. */
export class RecordedRouteProvider {
  public readonly calls: string[] = [];

  constructor(
    private readonly routes: Readonly<
      Record<string, RecordedRoute>
    > = RECORDED_ROUTES,
    private readonly escalation: Readonly<RecordedEscalation> = RECORDED_ESCALATION,
  ) {}

  private async replay(key: string, fixture: unknown): Promise<string> {
    const response = await new MockAgentProvider([
      { role: "assistant", content: JSON.stringify(fixture) },
    ]).generateNext([{ role: "user", content: key }]);
    return response.content;
  }

  async predict(id: string): Promise<RecordedRoute> {
    this.calls.push(id);
    const fixture = this.routes[id];
    if (!fixture) throw new Error(`No recorded route for query id: ${id}`);
    return JSON.parse(await this.replay(id, fixture)) as RecordedRoute;
  }

  async humanTriage(): Promise<RecordedEscalation> {
    return JSON.parse(
      await this.replay("human_triage", this.escalation),
    ) as RecordedEscalation;
  }
}

export function createRecordedRouteProvider(
  routes: Readonly<Record<string, RecordedRoute>> = RECORDED_ROUTES,
  escalation: Readonly<RecordedEscalation> = RECORDED_ESCALATION,
): RecordedRouteProvider {
  return new RecordedRouteProvider(routes, escalation);
}

/** The recorded route, not a keyword scan, decides the candidate. */
export async function predictRouteAndConfidence(
  id: string,
  provider: RecordedRouteProvider = createRecordedRouteProvider(),
): Promise<{
  candidate: Exclude<RouteTarget, "human_triage">;
  confidence: number;
  matches: number;
}> {
  const recorded = await provider.predict(id);
  return {
    candidate: recorded.route,
    confidence: recorded.confidence,
    matches: recorded.matches,
  };
}

export async function routeQuery(
  item: QueryItem,
  threshold = 0.75,
  provider: RecordedRouteProvider = createRecordedRouteProvider(),
): Promise<RoutingDecision> {
  const prediction = await predictRouteAndConfidence(item.id, provider);
  if (prediction.confidence >= threshold && prediction.matches > 0) {
    const recorded = await provider.predict(item.id);
    return {
      id: item.id,
      route: recorded.route,
      confidence: recorded.confidence,
      routedTo: recorded.handler,
      reasoning: `Confidence ${recorded.confidence} >= threshold ${threshold}. Automated dispatch to ${recorded.route}.`,
    };
  }
  const escalation = await provider.humanTriage();
  return {
    id: item.id,
    route: "human_triage",
    confidence: prediction.confidence,
    routedTo: escalation.handler,
    reasoning: escalation.reason,
  };
}

export async function routeBatch(
  items: readonly QueryItem[],
  threshold = 0.75,
  provider: RecordedRouteProvider = createRecordedRouteProvider(),
): Promise<BatchRoutingSummary> {
  const decisions = await Promise.all(
    items.map((item) => routeQuery(item, threshold, provider)),
  );
  const total = decisions.length;
  const automatedCount = decisions.filter(
    (d) => d.route !== "human_triage",
  ).length;
  const totalConfidence = decisions.reduce((sum, d) => sum + d.confidence, 0);
  return {
    decisions,
    total,
    automatedCount,
    escalatedCount: total - automatedCount,
    averageConfidence:
      total > 0 ? Number((totalConfidence / total).toFixed(4)) : 0,
  };
}
