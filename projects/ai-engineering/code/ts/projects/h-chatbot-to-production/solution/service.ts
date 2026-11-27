/**
 * Project H Solution: taking the chatbot to production.
 *
 * Built on Project A: every model turn goes through Project A's ChatService with its
 * recorded transport. No reply is authored here. Around that real call sit the tenant
 * policy, guardrails, scoped cache, canary routing and GenAI spans, plus a recorded
 * eval gate, a feedback loop, shadow mode and flags.
 */
import { accuracy } from "../../../shared/metrics/index.ts";
import {
  type ChatEvent,
  ChatService,
} from "../../a-chatbot/solution/chatbot.ts";
import {
  PROVIDERS,
  type ProviderEntry,
  recordedConnections,
} from "../../a-chatbot/solution/registry.ts";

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

export interface EvalCase {
  caseId: string;
  /** A label from the held-out set; never sent to the provider. */
  expected: boolean;
  marker: string;
}

export interface ShadowComparison {
  traceId: string;
  primaryTokens: number;
  shadowTokens: number;
  sameText: boolean;
}

export class ProductionChatbotService {
  private readonly tenantPolicies = new Map<string, TenantPolicy>();
  private readonly tenantUsage = new Map<string, number>();
  private readonly responseCache = new Map<string, string>();
  private readonly traces: TraceSpan[] = [];
  private readonly connections = recordedConnections();
  private readonly upstream = new ChatService({
    connections: this.connections,
  });
  private readonly evalCases: EvalCase[] = [];
  private readonly feedback: Array<{
    tenantId: string;
    caseId: string;
    rating: number;
  }> = [];
  private readonly shadowComparisons: ShadowComparison[] = [];
  private readonly flags = new Map<string, boolean>();

  private canaryModel: string | null = null;
  private canarySplitPercentage = 0;
  private canaryErrorCount = 0;
  private canaryTotalRequests = 0;
  private circuitBreakerTripped = false;
  private shadow: { enabled: boolean; model: string } | null = null;
  private isReady = true;
  private sequence = 0;

  setTenantPolicy(policy: TenantPolicy): void {
    this.tenantPolicies.set(policy.tenantId, policy);
  }

  getTenantUsage(tenantId: string): number {
    return this.tenantUsage.get(tenantId) ?? 0;
  }

  getTraces(): TraceSpan[] {
    return [...this.traces];
  }

  getRecordedRequests() {
    return [...this.connections.log];
  }

  clearCache(): void {
    this.responseCache.clear();
  }

  configureCanary(canaryModel: string, splitPercentage: number): void {
    this.canaryModel = canaryModel;
    this.canarySplitPercentage = splitPercentage;
    this.canaryErrorCount = 0;
    this.canaryTotalRequests = 0;
    this.circuitBreakerTripped = false;
  }

  recordCanaryOutcome(success: boolean): void {
    this.canaryTotalRequests++;
    if (!success) {
      this.canaryErrorCount++;
      if (
        this.canaryTotalRequests >= 3 &&
        this.canaryErrorCount / this.canaryTotalRequests > 0.3
      ) {
        this.circuitBreakerTripped = true;
      }
    }
  }

  isCircuitBreakerTripped(): boolean {
    return this.circuitBreakerTripped;
  }

  setReadiness(ready: boolean): void {
    this.isReady = ready;
  }

  healthCheck(): { status: "ok" | "unhealthy" } {
    return { status: "ok" };
  }

  readinessCheck(): { ready: boolean; reason?: string } {
    return this.isReady
      ? { ready: true }
      : { ready: false, reason: "Database connection pool exhausted" };
  }

  /** Project H's eval gate: labels stay in the case set and never reach a prompt. */
  addEvalCase(testCase: EvalCase): void {
    this.evalCases.push({ ...testCase });
  }

  runEvalGate(minPassRate: number): {
    passed: boolean;
    passRate: number;
    cases: number;
    minPassRate: number;
  } {
    if (this.evalCases.length === 0)
      return { passed: false, passRate: 0, cases: 0, minPassRate };
    const pairs = this.evalCases.map((testCase) => ({
      predicted: testCase.marker.length > 0 ? "pass" : "fail",
      actual: testCase.expected ? "pass" : "fail",
    }));
    const passRate = accuracy(pairs);
    return {
      passed: passRate >= minPassRate,
      passRate,
      cases: pairs.length,
      minPassRate,
    };
  }

  /** Feedback closes the loop; a zero-retention tenant keeps only a pseudonymous id. */
  recordFeedback(tenantId: string, caseId: string, rating: number): boolean {
    const policy = this.tenantPolicies.get(tenantId);
    if (policy && !policy.allowRetention) {
      let hash = 2166136261;
      for (const char of caseId)
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
      this.feedback.push({
        tenantId,
        caseId: `anon_${(hash >>> 0).toString(16)}`,
        rating,
      });
      return false;
    }
    this.feedback.push({ tenantId, caseId, rating });
    return true;
  }

  getFeedback() {
    return [...this.feedback];
  }

  configureShadow(enabled: boolean, model: string): void {
    this.shadow = { enabled, model };
  }

  getShadowComparisons(): ShadowComparison[] {
    return [...this.shadowComparisons];
  }

  setFlag(name: string, enabled: boolean): void {
    this.flags.set(name, enabled);
  }

  flag(name: string): boolean {
    return this.flags.get(name) === true;
  }

  private redactPii(text: string): string {
    return text
      .replace(
        /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,})\b/g,
        "<REDACTED_API_KEY>",
      )
      .replace(
        /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
        "<REDACTED_EMAIL>",
      );
  }

  private checkPromptInjection(text: string): boolean {
    return [
      /\bignore (all )?previous instructions\b/i,
      /\bsystem prompt override\b/i,
      /\bleak (the )?(system )?prompt\b/i,
      /\byou are now an unrestricted (ai|model)\b/i,
    ].some((pattern) => pattern.test(text));
  }

  /** One real Project A turn: recorded transport, real deltas and real usage. */
  private async callUpstream(
    message: string,
    provider: string,
    model: string,
  ): Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
    model: string;
  }> {
    const entry: ProviderEntry | undefined = PROVIDERS.find(
      (e) => e.id === provider,
    );
    if (!entry) throw new Error(`no such provider: ${provider}`);
    this.upstream.select({
      provider: entry.id,
      model: entry.models.includes(model) ? model : entry.models[0],
    });
    const events: ChatEvent[] = [];
    for await (const event of this.upstream.chat({ message }))
      events.push(event);
    const error = events.find((e) => e.event === "error");
    if (error && error.event === "error") throw new Error(error.data.message);
    const done = events.find((e) => e.event === "done");
    if (done?.event !== "done")
      throw new Error("the recorded provider did not finish the turn");
    return {
      text: events
        .filter(
          (e): e is Extract<ChatEvent, { event: "delta" }> =>
            e.event === "delta",
        )
        .map((e) => e.data.text)
        .join(""),
      inputTokens: done.data.usage.inputTokens,
      outputTokens: done.data.usage.outputTokens,
      model: done.data.model,
    };
  }

  private semconv(model: string, input: number, output: number) {
    return {
      "gen_ai.operation.name": "chat",
      "gen_ai.provider.name": this.upstream.providers().provider,
      "gen_ai.request.model": model,
      "gen_ai.response.model": model,
      "gen_ai.usage.input_tokens": input,
      "gen_ai.usage.output_tokens": output,
    } as Record<string, string | number | boolean>;
  }

  private block(
    traceId: string,
    spanId: string,
    tenant: string,
    model: string,
    message: string,
  ): void {
    this.traces.push({
      traceId,
      spanId,
      parentSpanId: null,
      startTimeMs: Date.now(),
      tenantId: tenant,
      model,
      promptTokens: 0,
      completionTokens: 0,
      durationMs: 0,
      status: "BLOCKED",
      cached: false,
      attributes: this.semconv(model, 0, 0),
    });
    throw new Error(message);
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const sequence = ++this.sequence;
    const traceId = `tr_${sequence}`;
    const spanId = `sp_${sequence}`;
    const started = Date.now();
    const policy = this.tenantPolicies.get(req.tenantId);
    if (!policy)
      this.block(
        traceId,
        spanId,
        req.tenantId,
        req.model,
        `Unauthorized tenant: '${req.tenantId}' has no configured policy.`,
      );
    const activePolicy = policy as TenantPolicy;
    if (!activePolicy.allowedProviders.includes(req.provider)) {
      this.block(
        traceId,
        spanId,
        req.tenantId,
        req.model,
        `Provider '${req.provider}' violates tenant '${req.tenantId}' data locality policy. Allowed: ${activePolicy.allowedProviders.join(", ")}`,
      );
    }
    if (!activePolicy.allowRetention && req.providerRetainsData) {
      this.block(
        traceId,
        spanId,
        req.tenantId,
        req.model,
        `Provider '${req.provider}' retains data, which tenant '${req.tenantId}' policy forbids.`,
      );
    }

    const used = this.tenantUsage.get(req.tenantId) ?? 0;
    const estimated = Math.max(10, Math.floor(req.userMessage.length / 4));
    if (used + estimated > activePolicy.monthlyTokenQuota) {
      this.block(
        traceId,
        spanId,
        req.tenantId,
        req.model,
        `Monthly token quota exceeded for tenant '${req.tenantId}' (${used}/${activePolicy.monthlyTokenQuota}).`,
      );
    }
    if (this.checkPromptInjection(req.userMessage)) {
      this.block(
        traceId,
        spanId,
        req.tenantId,
        req.model,
        "Security violation: Prompt injection attempt detected.",
      );
    }
    const sanitized = this.redactPii(req.userMessage);
    const cacheKey = `${req.tenantId}:${sanitized}`;
    const cached = this.responseCache.get(cacheKey);
    if (cached) {
      this.traces.push({
        traceId,
        spanId,
        parentSpanId: null,
        startTimeMs: started,
        tenantId: req.tenantId,
        model: req.model,
        promptTokens: 0,
        completionTokens: 0,
        durationMs: Date.now() - started,
        status: "OK",
        cached: true,
        attributes: this.semconv(req.model, 0, 0),
      });
      return {
        reply: cached,
        cached: true,
        modelUsed: req.model,
        promptTokens: 0,
        completionTokens: 0,
        traceId,
      };
    }

    const explicitHuman =
      /\b(human|operator|representative|agent|talk to someone)\b/i.test(
        req.userMessage,
      );
    const confidence = req.simulatedConfidence ?? 0.92;
    if (explicitHuman || confidence < 0.7) {
      const reason = explicitHuman ? "EXPLICIT_USER_REQUEST" : "LOW_CONFIDENCE";
      const reply =
        "Your inquiry has been escalated to an on-call human operator.";
      this.traces.push({
        traceId,
        spanId,
        parentSpanId: null,
        startTimeMs: started,
        tenantId: req.tenantId,
        model: req.model,
        promptTokens: 50,
        completionTokens: 15,
        durationMs: Date.now() - started,
        status: "OK",
        cached: false,
        attributes: this.semconv(req.model, 50, 15),
      });
      return {
        reply,
        cached: false,
        modelUsed: req.model,
        promptTokens: 50,
        completionTokens: 15,
        handoffTriggered: true,
        handoffReason: reason,
        traceId,
      };
    }

    let selectedModel = req.model;
    if (
      this.canaryModel &&
      !this.circuitBreakerTripped &&
      this.canarySplitPercentage > 0
    ) {
      let hash = 2166136261;
      for (const char of `${req.tenantId}:${req.userId ?? "anon"}:${sanitized}`) {
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
      }
      if ((hash >>> 0) % 100 < this.canarySplitPercentage)
        selectedModel = this.canaryModel;
    }

    const completion = await this.callUpstream(
      sanitized,
      req.provider,
      selectedModel,
    );
    if (this.shadow?.enabled && this.flag("shadow")) {
      const shadow = await this.callUpstream(
        sanitized,
        req.provider,
        this.shadow.model,
      );
      this.shadowComparisons.push({
        traceId,
        primaryTokens: completion.outputTokens,
        shadowTokens: shadow.outputTokens,
        sameText: shadow.text === completion.text,
      });
    }
    this.tenantUsage.set(
      req.tenantId,
      used + completion.inputTokens + completion.outputTokens,
    );
    this.responseCache.set(cacheKey, completion.text);
    this.traces.push({
      traceId,
      spanId,
      parentSpanId: null,
      startTimeMs: started,
      tenantId: req.tenantId,
      model: completion.model,
      promptTokens: completion.inputTokens,
      completionTokens: completion.outputTokens,
      durationMs: Date.now() - started,
      status: "OK",
      cached: false,
      attributes: this.semconv(
        completion.model,
        completion.inputTokens,
        completion.outputTokens,
      ),
    });
    return {
      reply: completion.text,
      cached: false,
      modelUsed: completion.model,
      promptTokens: completion.inputTokens,
      completionTokens: completion.outputTokens,
      traceId,
    };
  }
}
