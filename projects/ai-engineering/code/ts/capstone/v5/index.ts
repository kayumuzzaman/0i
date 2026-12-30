/**
 * Lore Capstone v5 = v4 + measured evals and trace telemetry.
 *
 * Retrieval metrics come from the shared measurement layer. Every provider call made by
 * any inherited route is wrapped in a GenAI-attributed span, so the traces describe the
 * real cumulative service rather than a separate toy recorder.
 */
import {
  meanReciprocalRank,
  recallAtKFromLists,
} from "../../shared/metrics/index.ts";
import {
  type AppOptions,
  createApp as createV4App,
  createService as createV4Service,
  jsonBody,
  type LoreService,
  requireScope,
  type ServiceOptions,
} from "../v4/index.ts";

export * from "../v4/index.ts";

export const VERSION = "v5" as const;
/** A plain decimal number. `Number` alone also reads "", " " and "0x1". */
const DECIMAL = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?[0-9]+)?$/i;
export const V5_CAPABILITIES = [
  "evals.shared-metrics",
  "evals.pass-at-k",
  "telemetry.genai-spans",
  "telemetry.drift",
] as const;

export interface FaithfulnessResult {
  score: number;
  ungroundedClaims: string[];
}

export interface TraceSpan {
  traceId: string;
  /** Whose call this was: `GET /telemetry` shows a tenant only its own spans. */
  tenantId: string;
  spanId: string;
  parentId?: string;
  name: string;
  attributes: Record<string, unknown>;
  startTimeMs: number;
  durationMs: number;
}

export interface DriftDetectionResult {
  hasDrift: boolean;
  baseline: number;
  currentMean: number;
  delta: number;
  driftPercentage: number;
}

export class LoreEvalSuite {
  recallAtK(retrieved: string[][], relevant: string[][], k: number): number {
    if (retrieved.length === 0 || retrieved.length !== relevant.length)
      return 0;
    return recallAtKFromLists(retrieved, relevant, k);
  }

  mrr(rankedQueries: Array<{ ranked: string[]; relevant: string[] }>): number {
    return meanReciprocalRank(rankedQueries);
  }

  /** pass^k: the fraction of cases whose k recorded trials all succeeded. */
  passAtK(trialsPerCase: boolean[][]): number {
    if (trialsPerCase.length === 0) return 0;
    const successes = trialsPerCase.filter(
      (trials) => trials.length > 0 && trials.every(Boolean),
    ).length;
    return successes / trialsPerCase.length;
  }

  faithfulness(claims: string[], context: string): FaithfulnessResult {
    if (claims.length === 0) return { score: 1, ungroundedClaims: [] };
    const lower = context.toLowerCase();
    const numbersInContext: string[] = context.match(/\b\d+\b/g) ?? [];
    const ungrounded = claims.filter((claim) => {
      // "500 records" is not grounded in a text that says 200, however similar it is.
      const numbers: string[] = claim.match(/\b\d+\b/g) ?? [];
      if (!numbers.every((n) => numbersInContext.includes(n))) return true;
      const words = claim
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, "")
        .split(" ")
        .filter((w) => w.length > 3);
      if (words.length === 0) return false;
      return words.filter((w) => lower.includes(w)).length / words.length < 0.6;
    });
    return {
      score: (claims.length - ungrounded.length) / claims.length,
      ungroundedClaims: ungrounded,
    };
  }

  passRate(trials: boolean[]): number {
    return trials.length === 0
      ? 0
      : trials.filter(Boolean).length / trials.length;
  }
}

export class LoreTelemetryCollector {
  private readonly spans: TraceSpan[] = [];
  private counter = 0;

  record(
    span: Omit<TraceSpan, "spanId" | "startTimeMs"> & { startTimeMs?: number },
  ): TraceSpan {
    const recorded: TraceSpan = {
      ...span,
      spanId: `sp_${++this.counter}`,
      startTimeMs: span.startTimeMs ?? Date.now() - span.durationMs,
    };
    this.spans.push(recorded);
    return recorded;
  }

  forTrace(traceId: string): TraceSpan[] {
    return this.spans.filter((s) => s.traceId === traceId);
  }

  forTenant(tenantId: string): TraceSpan[] {
    return this.spans.filter((s) => s.tenantId === tenantId);
  }

  all(): readonly TraceSpan[] {
    return this.spans;
  }

  /**
   * `driftPercentage` is the drop below the baseline as a fraction of it. It is negative
   * when the metric got better, and an improvement is never drift.
   */
  drift(
    baseline: number,
    recent: number[],
    threshold = 0.15,
  ): DriftDetectionResult {
    if (recent.length === 0) {
      return {
        hasDrift: false,
        baseline,
        currentMean: baseline,
        delta: 0,
        driftPercentage: 0,
      };
    }
    const currentMean = recent.reduce((a, b) => a + b, 0) / recent.length;
    const delta = baseline - currentMean;
    const driftPercentage = baseline > 0 ? delta / baseline : 0;
    return {
      hasDrift: driftPercentage >= threshold,
      baseline,
      currentMean,
      delta,
      driftPercentage,
    };
  }
}

export const evalSuiteOf = (service: LoreService): LoreEvalSuite =>
  service.state.evals as LoreEvalSuite;
export const telemetryOf = (service: LoreService): LoreTelemetryCollector =>
  service.state.telemetry as LoreTelemetryCollector;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV4Service(options);
  service.capabilities.push(...V5_CAPABILITIES);
  service.scopes.push("evals:read", "telemetry:read");
  const telemetry = new LoreTelemetryCollector();
  service.state.evals = new LoreEvalSuite();
  service.state.telemetry = telemetry;

  // Wrap the inherited provider call: all routes (chat, agent, media, digest) now
  // emit the same GenAI-attributed span shape.
  const complete = service.complete.bind(service);
  let traceCount = 0;
  service.complete = async (request, caller) => {
    const traceId = `tr_${traceCount++}`;
    const started = Date.now();
    const record = (outcome: Record<string, unknown>) =>
      telemetry.record({
        traceId,
        tenantId: request.tenantId,
        // OpenTelemetry's GenAI span name is "{operation} {model}". Lore's own
        // fields go under lore.*, not into the gen_ai namespace.
        name: `chat ${request.model}`,
        attributes: {
          "gen_ai.operation.name": "chat",
          "gen_ai.request.model": request.model,
          "lore.request.purpose": request.purpose,
          ...outcome,
        },
        durationMs: Date.now() - started,
      });
    try {
      const response = await complete(request, caller);
      record({
        "gen_ai.provider.name": response.provider,
        "gen_ai.response.model": response.model,
        "gen_ai.usage.input_tokens": response.usage.inputTokens,
        "gen_ai.usage.output_tokens": response.usage.outputTokens,
        "lore.data_retention": response.retained
          ? "retained"
          : "zero-retention",
      });
      return response;
    } catch (error) {
      // A call that failed is the one you will look for, so it gets a span as well.
      record({ "error.type": (error as Error).name });
      throw error;
    }
  };
  return service;
}

export function createApp(
  options: AppOptions = { service: createService() },
): HonoApp {
  return createV4App({
    service: options.service,
    extend(app, svc) {
      app.post("/evals/run", requireScope(svc, "evals:read"), async (c) => {
        const body = await jsonBody<{
          retrieved?: string[][];
          relevant?: string[][];
          k?: number;
          claims?: string[];
          context?: string;
          trials?: boolean[][];
        }>(c);
        const suite = evalSuiteOf(svc);
        return c.json({
          recallAtK: suite.recallAtK(
            body.retrieved ?? [],
            body.relevant ?? [],
            body.k ?? 3,
          ),
          faithfulness: suite.faithfulness(
            body.claims ?? [],
            body.context ?? "",
          ),
          passAtK: suite.passAtK(body.trials ?? []),
        });
      });

      app.get("/evals/drift", requireScope(svc, "evals:read"), (c) => {
        const written = [
          c.req.query("baseline") ?? "0",
          ...(c.req.query("recent") ?? "").split(",").filter(Boolean),
        ];
        const [baseline = 0, ...recent] = written.map(Number);
        if (
          !written.every((text) => DECIMAL.test(text)) ||
          ![baseline, ...recent].every(Number.isFinite)
        ) {
          return c.json({ error: "baseline and recent must be numbers" }, 400);
        }
        return c.json(telemetryOf(svc).drift(baseline, recent));
      });

      app.get("/telemetry", requireScope(svc, "telemetry:read"), (c) => {
        const traceId = c.req.query("traceId");
        const own = telemetryOf(svc).forTenant(c.get("session").tenantId);
        return c.json({
          spans: traceId ? own.filter((s) => s.traceId === traceId) : own,
        });
      });

      options.extend?.(app, svc);
    },
  });
}

type HonoApp = ReturnType<typeof createV4App>;
