/**
 * Project H Starter: Taking the Chatbot to Production
 */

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
    // TODO: Implement gateway policies, quotas, prompt injection checks, PII redaction, caching, and tracing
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
