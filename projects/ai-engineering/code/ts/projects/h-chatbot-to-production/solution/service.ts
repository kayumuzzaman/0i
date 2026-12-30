/**
 * Project H Solution: taking the chatbot to production.
 *
 * Built on Project A: every model turn goes through Project A's ChatService with its
 * recorded transport. No reply is authored here. Around that real call sit the tenant
 * policy, guardrails, scoped cache, canary routing and GenAI spans, plus a recorded
 * eval gate, a feedback loop, shadow mode and flags.
 */
import { createHash } from "node:crypto";
import { isLive } from "../../../shared/live/index.ts";
import { accuracy } from "../../../shared/metrics/index.ts";
import {
  type ChatEvent,
  ChatService,
  RequestError,
} from "../../a-chatbot/solution/chatbot.ts";
import {
  liveConnections,
  PROVIDERS,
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

export interface EvalCase {
  caseId: string;
  /** The question. It is the only part of the case that is sent to the provider. */
  prompt: string;
  /** The label. True: the reply must carry the marker. False: it must not. */
  expected: boolean;
  marker: string;
}

export interface ShadowComparison {
  traceId: string;
  primaryTokens: number;
  shadowTokens: number;
  sameText: boolean;
}

// The breaker looks at the latest calls only, and waits for enough of them: one bad
// answer in three is noise, and a long good past must not hide an outage.
const CANARY_WINDOW = 20;
const CANARY_MIN_CALLS = 10;
const CANARY_MAX_ERROR_RATE = 0.3;

const offers = (provider: string, model: string): boolean =>
  PROVIDERS.some((e) => e.id === provider && e.models.includes(model));

/** An experiment with a model that no provider offers would test the stable model again. */
function requireKnownModel(model: string): void {
  if (!PROVIDERS.some((e) => e.models.includes(model)))
    throw new Error(`Unknown model: no provider offers '${model}'.`);
}

// Chapter 36's phrases for a person. A bare "operator" or "agent" is an ordinary word in
// an engineering chatbot ("a Kubernetes operator"), so "need an operator" is left out too.
const PERSON = String.raw`(?:(?:a|an|the|your) )?(?:(?:real|live|actual|human) )?(?:human|person|agent|representative|operator|someone|somebody)\b`;
const HUMAN_REQUEST = [
  String.raw`\b(?:talk|speak|chat)(?:ing)? (?:to|with) ${PERSON}`,
  String.raw`\b(?:transfer|connect|escalate|put) me (?:to|with|through to) ${PERSON}`,
  String.raw`\bget me (?:a|an) (?:(?:real|live|actual) )?(?:human|person|agent|representative|operator)\b`,
  String.raw`\b(?:want|need) (?:a |an )?(?:(?:real|live|actual) )?(?:human|person|representative)\b`,
  String.raw`\b(?:real|live|actual) (?:person|human)\b|\b(?:human|live) agent\b`,
  String.raw`^\W*(?:human|agent|representative|operator)(?:,? please)?\W*$`,
].map((pattern) => new RegExp(pattern, "i"));

export class ProductionChatbotService {
  private readonly tenantPolicies = new Map<string, TenantPolicy>();
  private readonly tenantUsage = new Map<string, number>();
  private readonly responseCache = new Map<
    string,
    { text: string; model: string }
  >();
  private readonly traces: TraceSpan[] = [];
  /**
   * One Project A service per tenant, user and conversation. A ChatService resends its
   * whole history, so a shared one would send one tenant's messages with another's.
   * In production, keep them in a session store with an expiry.
   */
  private readonly conversations = new Map<string, ChatService>();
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
  private canaryOutcomes: boolean[] = [];
  private circuitBreakerTripped = false;
  private shadow: { enabled: boolean; model: string } | null = null;
  private isReady = true;
  private sequence = 0;

  /**
   * The tests pass connections that fail; the default replays the recordings. With
   * `LIVE=1` (and outside a test run) the default is Project A's live connections
   * instead: the Ollama entry needs no key, the hosted ones read theirs.
   */
  constructor(
    private readonly connections = isLive()
      ? liveConnections()
      : recordedConnections(),
  ) {}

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
    // A live run records nothing: its requests went to the network.
    const { log } = this.connections as Partial<
      ReturnType<typeof recordedConnections>
    >;
    return log ? [...log] : [];
  }

  clearCache(): void {
    this.responseCache.clear();
  }

  configureCanary(canaryModel: string, splitPercentage: number): void {
    requireKnownModel(canaryModel);
    this.canaryModel = canaryModel;
    this.canarySplitPercentage = splitPercentage;
    this.canaryOutcomes = [];
    this.circuitBreakerTripped = false;
  }

  recordCanaryOutcome(success: boolean): void {
    this.canaryOutcomes = [...this.canaryOutcomes, success].slice(
      -CANARY_WINDOW,
    );
    const calls = this.canaryOutcomes.length;
    const errors = this.canaryOutcomes.filter((ok) => !ok).length;
    if (calls >= CANARY_MIN_CALLS && errors / calls > CANARY_MAX_ERROR_RATE)
      this.circuitBreakerTripped = true;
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

  /** Ask the chatbot each case's question and compare the replies with the labels. */
  async runEvalGate(
    minPassRate: number,
    provider = "ollama",
    model = PROVIDERS.find((entry) => entry.id === provider)?.models[0] ?? "",
  ): Promise<{
    passed: boolean;
    passRate: number;
    cases: number;
    minPassRate: number;
  }> {
    if (this.evalCases.length === 0)
      return { passed: false, passRate: 0, cases: 0, minPassRate };
    const pairs: { predicted: string; actual: string }[] = [];
    for (const testCase of this.evalCases) {
      let predicted = "error"; // no answer is not a right answer
      try {
        const { text } = await this.callUpstream(
          new ChatService({ connections: this.connections }),
          testCase.prompt,
          provider,
          model,
        );
        predicted = text.toLowerCase().includes(testCase.marker.toLowerCase())
          ? "found"
          : "missing";
      } catch {
        // The case stays an error.
      }
      pairs.push({
        predicted,
        actual: testCase.expected ? "found" : "missing",
      });
    }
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
    requireKnownModel(model);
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
        /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g,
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

  private conversation(req: ChatRequest): ChatService {
    const fresh = new ChatService({ connections: this.connections });
    if (!req.userId || !req.conversationId) return fresh;
    const key = JSON.stringify([req.tenantId, req.userId, req.conversationId]);
    const known = this.conversations.get(key) ?? fresh;
    this.conversations.set(key, known);
    return known;
  }

  /**
   * The original text, not the redacted one, which would merge "tickets of alice@…" with
   * "tickets of bob@…". The hash keeps that text out of the cache keys.
   */
  private cacheKey(req: ChatRequest): string {
    const groups = [...new Set(req.accessGroups ?? [])].sort();
    return createHash("sha256")
      .update(
        JSON.stringify([
          req.tenantId,
          groups,
          req.provider,
          req.model,
          req.userMessage,
        ]),
      )
      .digest("hex");
  }

  /** One real Project A turn: recorded transport, real deltas and real usage. */
  private async callUpstream(
    conversation: ChatService,
    message: string,
    provider: string,
    model: string,
  ): Promise<{
    text: string;
    inputTokens: number;
    outputTokens: number;
    model: string;
  }> {
    conversation.select({ provider, model }); // refuses an unknown provider or model
    const events: ChatEvent[] = [];
    for await (const event of conversation.chat({ message }))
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

  private semconv(provider: string, span: TraceSpan): TraceSpan["attributes"] {
    return {
      "gen_ai.operation.name": "chat",
      "gen_ai.provider.name": provider,
      "gen_ai.request.model": span.model,
      "gen_ai.response.model": span.model,
      "gen_ai.usage.input_tokens": span.promptTokens,
      "gen_ai.usage.output_tokens": span.completionTokens,
    };
  }

  private blocked(span: TraceSpan, message: string): Error {
    span.status = "BLOCKED";
    return new Error(message);
  }

  private respond(span: TraceSpan, reply: string): ChatResponse {
    return {
      reply,
      cached: span.cached,
      modelUsed: span.model,
      promptTokens: span.promptTokens,
      completionTokens: span.completionTokens,
      traceId: span.traceId,
    };
  }

  /** Every request leaves exactly one span, also when it is blocked or fails. */
  async chat(req: ChatRequest): Promise<ChatResponse> {
    const sequence = ++this.sequence;
    const span: TraceSpan = {
      traceId: `tr_${sequence}`,
      spanId: `sp_${sequence}`,
      parentSpanId: null,
      startTimeMs: Date.now(),
      tenantId: req.tenantId,
      model: req.model,
      promptTokens: 0,
      completionTokens: 0,
      durationMs: 0,
      status: "OK",
      cached: false,
      attributes: {},
    };
    try {
      return await this.answer(req, span);
    } catch (error) {
      if (span.status !== "BLOCKED") span.status = "ERROR";
      throw error;
    } finally {
      span.durationMs = Date.now() - span.startTimeMs;
      span.attributes = this.semconv(req.provider, span);
      this.traces.push(span);
    }
  }

  private async answer(
    req: ChatRequest,
    span: TraceSpan,
  ): Promise<ChatResponse> {
    const policy = this.tenantPolicies.get(req.tenantId);
    if (!policy)
      throw this.blocked(
        span,
        `Unauthorized tenant: '${req.tenantId}' has no configured policy.`,
      );
    if (!policy.allowedProviders.includes(req.provider))
      throw this.blocked(
        span,
        `Provider '${req.provider}' violates tenant '${req.tenantId}' data locality policy. Allowed: ${policy.allowedProviders.join(", ")}`,
      );
    if (!policy.allowRetention && req.providerRetainsData)
      throw this.blocked(
        span,
        `Provider '${req.provider}' retains data, which tenant '${req.tenantId}' policy forbids.`,
      );
    const used = this.getTenantUsage(req.tenantId);
    const estimated = Math.max(10, Math.floor(req.userMessage.length / 4));
    if (used + estimated > policy.monthlyTokenQuota)
      throw this.blocked(
        span,
        `Monthly token quota exceeded for tenant '${req.tenantId}' (${used}/${policy.monthlyTokenQuota}).`,
      );
    if (this.checkPromptInjection(req.userMessage))
      throw this.blocked(
        span,
        "Security violation: Prompt injection attempt detected.",
      );

    const sanitized = this.redactPii(req.userMessage);
    const conversation = this.conversation(req);
    const history = conversation.history();
    // Only a first question is cached: a follow-up means something else in each conversation.
    const cacheKey = history.length === 0 ? this.cacheKey(req) : null;
    const hit = cacheKey ? this.responseCache.get(cacheKey) : undefined;
    if (hit) {
      conversation.replaceHistory([
        { role: "user", content: sanitized },
        { role: "assistant", content: hit.text },
      ]);
      span.cached = true;
      span.model = hit.model;
      return this.respond(span, hit.text);
    }

    const explicitHuman = HUMAN_REQUEST.some((p) => p.test(req.userMessage));
    if (explicitHuman || (req.simulatedConfidence ?? 0.92) < 0.7) {
      span.promptTokens = 50; // placeholders: no model was called
      span.completionTokens = 15;
      return {
        ...this.respond(
          span,
          "Your inquiry has been escalated to an on-call human operator.",
        ),
        handoffTriggered: true,
        handoffReason: explicitHuman
          ? "EXPLICIT_USER_REQUEST"
          : "LOW_CONFIDENCE",
      };
    }

    const canary = this.routeToCanary(req, sanitized);
    if (canary) span.model = canary;
    let completion: Awaited<ReturnType<typeof this.callUpstream>>;
    try {
      completion = await this.callUpstream(
        conversation,
        sanitized,
        req.provider,
        span.model,
      );
    } catch (error) {
      // A request that Project A refuses (too long, say) is not the canary's fault.
      if (canary && !(error instanceof RequestError))
        this.recordCanaryOutcome(false);
      throw error;
    }
    if (canary) this.recordCanaryOutcome(true);

    if (
      this.shadow?.enabled &&
      this.flag("shadow") &&
      offers(req.provider, this.shadow.model)
    ) {
      // The shadow answers a copy of the conversation, so its reply never joins the real one.
      const copy = new ChatService({ connections: this.connections });
      copy.replaceHistory(history);
      try {
        const shadow = await this.callUpstream(
          copy,
          sanitized,
          req.provider,
          this.shadow.model,
        );
        this.shadowComparisons.push({
          traceId: span.traceId,
          primaryTokens: completion.outputTokens,
          shadowTokens: shadow.outputTokens,
          sameText: shadow.text === completion.text,
        });
      } catch {
        // The user has a good answer already: a failing shadow must not take it away.
      }
    }
    span.model = completion.model;
    span.promptTokens = completion.inputTokens;
    span.completionTokens = completion.outputTokens;
    this.tenantUsage.set(
      req.tenantId,
      this.getTenantUsage(req.tenantId) +
        completion.inputTokens +
        completion.outputTokens,
    );
    if (cacheKey)
      this.responseCache.set(cacheKey, {
        text: completion.text,
        model: completion.model,
      });
    return this.respond(span, completion.text);
  }

  /**
   * The canary model for this request, or null. The choice is a hash of the user, so one
   * user never switches between two models. A request with no user goes by its text.
   */
  private routeToCanary(req: ChatRequest, sanitized: string): string | null {
    if (
      !this.canaryModel ||
      this.circuitBreakerTripped ||
      !offers(req.provider, this.canaryModel)
    )
      return null;
    let hash = 2166136261;
    for (const char of `${req.tenantId}:${req.userId || sanitized}`)
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    return (hash >>> 0) % 100 < this.canarySplitPercentage
      ? this.canaryModel
      : null;
  }
}
