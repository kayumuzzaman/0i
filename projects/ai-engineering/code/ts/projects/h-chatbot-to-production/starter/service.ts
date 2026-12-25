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

  clearCache(): void {}

  configureCanary(_canaryModel: string, _splitPercentage: number): void {}

  recordCanaryOutcome(_success: boolean): void {}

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
