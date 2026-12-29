/**
 * Project H Starter: Taking the Chatbot to Production
 */
import { recordedConnections } from "../../a-chatbot/solution/registry.ts";

export interface TenantPolicy {
  tenantId: string;
  allowedProviders: string[];
  allowRetention: boolean;
  monthlyTokenQuota: number;
}

export interface ChatRequest {
  tenantId: string;
  userMessage: string;
  provider: string;
  model: string;
  userId?: string;
  /** Continues this user's conversation. Without it (or a userId) a request stands alone. */
  conversationId?: string;
  /** The reader's groups: a cached answer is only for readers with the same ones. */
  accessGroups?: string[];
  simulatedConfidence?: number;
  providerRetainsData?: boolean;
}

export interface ChatResponse {
  reply: string;
  cached: boolean;
  modelUsed: string;
  promptTokens: number;
  completionTokens: number;
  handoffTriggered?: boolean;
  handoffReason?: string;
  traceId: string;
}

export interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  startTimeMs: number;
  tenantId: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
  status: "OK" | "ERROR" | "BLOCKED";
  cached: boolean;
  attributes: Record<string, string | number | boolean>;
}

/** One case of the held-out set that the eval gate runs before a release. */
export interface EvalCase {
  caseId: string;
  /** The question. It is the only part of the case that is sent to the provider. */
  prompt: string;
  /** The label. True: the reply must carry the marker. False: it must not. */
  expected: boolean;
  marker: string;
}

/** The primary and the shadow model's answers to one request, compared. */
export interface ShadowComparison {
  traceId: string;
  primaryTokens: number;
  shadowTokens: number;
  sameText: boolean;
}

export class ProductionChatbotService {
  /** The tests pass connections that fail; the default replays the recordings. */
  constructor(protected readonly connections = recordedConnections()) {}

  setTenantPolicy(_policy: TenantPolicy): void {
    // TODO: Register tenant policy
  }

  getTenantUsage(_tenantId: string): number {
    return 0;
  }

  getTraces(): TraceSpan[] {
    return [];
  }

  /** Every request that reached a provider, from the connections' own log. Given. */
  getRecordedRequests() {
    return [...this.connections.log];
  }

  clearCache(): void {}

  configureCanary(_canaryModel: string, _splitPercentage: number): void {}

  recordCanaryOutcome(_success: boolean): void {
    // TODO: trip the breaker when more than 30% of the latest 20 calls failed, but not
    // before the tenth call.
  }

  isCircuitBreakerTripped(): boolean {
    return false;
  }

  setReadiness(_ready: boolean): void {}

  healthCheck(): { status: "ok" | "unhealthy" } {
    return { status: "unhealthy" };
  }

  readinessCheck(): { ready: boolean; reason?: string } {
    return { ready: false };
  }

  addEvalCase(_testCase: EvalCase): void {}

  async runEvalGate(minPassRate: number): Promise<{
    passed: boolean;
    passRate: number;
    cases: number;
    minPassRate: number;
  }> {
    // TODO: send each case's prompt to the chatbot. A case passes when the reply carries
    // the marker exactly when that was expected. A failed call or no cases is not a pass.
    return { passed: false, passRate: 0, cases: 0, minPassRate };
  }

  recordFeedback(_tenantId: string, _caseId: string, _rating: number): boolean {
    // TODO: true when the case id was kept, false when it was replaced by a pseudonym
    // because the tenant allows no retention.
    return false;
  }

  getFeedback(): Array<{ tenantId: string; caseId: string; rating: number }> {
    return [];
  }

  configureShadow(_enabled: boolean, _model: string): void {
    // TODO: refuse a model that no provider offers. While the flag "shadow" is on, this
    // model answers each request too, and the two answers are compared.
  }

  getShadowComparisons(): ShadowComparison[] {
    return [];
  }

  setFlag(_name: string, _enabled: boolean): void {}

  flag(_name: string): boolean {
    return false;
  }

  async chat(_req: ChatRequest): Promise<ChatResponse> {
    // TODO: Implement gateway policies, quotas, prompt injection checks, PII redaction, caching, and tracing.
    // Every model turn goes through Project A's ChatService. It keeps one conversation and
    // resends it, so create one per tenant, user and conversation.
    return {
      reply: "Not implemented",
      cached: false,
      modelUsed: "none",
      promptTokens: 0,
      completionTokens: 0,
      traceId: "tr_stub",
    };
  }
}
