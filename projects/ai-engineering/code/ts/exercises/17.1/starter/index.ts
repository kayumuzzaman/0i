/**
 * Exercise 17.1 Starter: confidence-based routing on a recorded seam.
 *
 * TODO:
 * 1. `predictRouteAndConfidence` — ask `RecordedRouteProvider` for the recorded
 *    route of the query id.
 * 2. `routeQuery` — apply the confidence gate to the recorded value and use
 *    the recorded handler/escalation text.
 * 3. `routeBatch` — gather decisions and compute the summary.
 *
 * Never scan the query text for keywords; unrecorded ids must fail closed.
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

export const RECORDED_ROUTES: Readonly<Record<string, RecordedRoute>> = {};

export const RECORDED_ESCALATION: Readonly<RecordedEscalation> = {
  handler: "human_triage_queue",
  reason: "Escalated to human review.",
};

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

export async function predictRouteAndConfidence(
  id: string,
  provider: RecordedRouteProvider = createRecordedRouteProvider(),
): Promise<{
  candidate: Exclude<RouteTarget, "human_triage">;
  confidence: number;
  matches: number;
}> {
  void id;
  void provider;
  throw new Error("TODO: implement predictRouteAndConfidence in Exercise 17.1");
}

export async function routeQuery(
  item: QueryItem,
  threshold = 0.75,
  provider: RecordedRouteProvider = createRecordedRouteProvider(),
): Promise<RoutingDecision> {
  void item;
  void threshold;
  void provider;
  throw new Error("TODO: implement routeQuery in Exercise 17.1");
}

export async function routeBatch(
  items: readonly QueryItem[],
  threshold = 0.75,
  provider: RecordedRouteProvider = createRecordedRouteProvider(),
): Promise<BatchRoutingSummary> {
  void items;
  void threshold;
  void provider;
  throw new Error("TODO: implement routeBatch in Exercise 17.1");
}
