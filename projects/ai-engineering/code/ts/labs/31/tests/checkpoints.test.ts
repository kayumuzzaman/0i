import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ObsModule from "../solution/observability_pipeline.ts";

const obsMod = await load<typeof ObsModule>("observability_pipeline");

describe("Lab 31: Production Observability Pipeline & Root-Cause Playbook", () => {
  const pipeline = new obsMod.ObservabilityPipeline();

  it("Checkpoint 1: aggregates OpenTelemetry spans and computes cost", () => {
    const spans: ObsModule.OpenTelemetrySpan[] = [
      {
        spanId: "root",
        name: "POST /agent",
        service: "gateway",
        startTimeMs: 1000,
        durationMs: 800,
        status: "OK",
        attributes: {},
      },
      {
        spanId: "child1",
        parentSpanId: "root",
        name: "chat claude-sonnet-5-5",
        service: "llm",
        startTimeMs: 1200,
        durationMs: 400,
        status: "OK",
        attributes: {
          "gen_ai.usage.input_tokens": 1200,
          "gen_ai.usage.output_tokens": 300,
        },
      },
      {
        spanId: "child2",
        parentSpanId: "root",
        name: "execute_tool query_database",
        service: "tool-runner",
        startTimeMs: 1600,
        durationMs: 200,
        status: "ERROR",
        attributes: {
          "error.type": "ConnectionRefused",
        },
      },
    ];

    const summary = pipeline.aggregateTrace("trace-abc-123", spans);
    expect(summary.traceId).toBe("trace-abc-123");
    expect(summary.spanCount).toBe(3);
    expect(summary.errorCount).toBe(1);
    expect(summary.totalTokens).toBe(1500);
    expect(summary.promptTokens).toBe(1200);
    expect(summary.completionTokens).toBe(300);
    expect(summary.estimatedCostUsd).toBe(0.0054);
    expect(summary.totalDurationMs).toBe(800);
  });

  it("Checkpoint 2: classifies 6 planted faults into correct root-cause stages", () => {
    // 1. Retrieval empty
    const retrievalFault: ObsModule.OpenTelemetrySpan[] = [
      {
        spanId: "rag_span",
        name: "rag.hybrid_search",
        service: "retrieval",
        startTimeMs: 100,
        durationMs: 50,
        status: "OK",
        attributes: { "retrieval.hit_count": 0 },
      },
    ];
    const diag1 = pipeline.diagnoseRootCause(retrievalFault);
    expect(diag1.stage).toBe("STAGE_2_RETRIEVAL");
    expect(diag1.culpritSpanId).toBe("rag_span");

    // 2. Context window overflow / loop thrashing
    const contextFault: ObsModule.OpenTelemetrySpan[] = [
      {
        spanId: "llm_spike",
        name: "chat claude-sonnet-5-5",
        service: "llm",
        startTimeMs: 100,
        durationMs: 2000,
        status: "OK",
        attributes: {
          "gen_ai.usage.input_tokens": 35000,
          "gen_ai.usage.output_tokens": 500,
        },
      },
    ];
    const diag2 = pipeline.diagnoseRootCause(contextFault);
    expect(diag2.stage).toBe("STAGE_3_PROMPT_CONTEXT");

    // 3. Model inference failure
    const inferenceFault: ObsModule.OpenTelemetrySpan[] = [
      {
        spanId: "model_err",
        name: "chat claude-sonnet-5-5",
        service: "llm",
        startTimeMs: 100,
        durationMs: 300,
        status: "ERROR",
        attributes: { "error.type": "RateLimitError" },
      },
    ];
    const diag3 = pipeline.diagnoseRootCause(inferenceFault);
    expect(diag3.stage).toBe("STAGE_4_MODEL_INFERENCE");
    expect(diag3.culpritSpanId).toBe("model_err");

    // 4. Tool execution failure
    const toolFault: ObsModule.OpenTelemetrySpan[] = [
      {
        spanId: "tool_err",
        name: "execute_tool db_query",
        service: "tools",
        startTimeMs: 100,
        durationMs: 500,
        status: "ERROR",
        attributes: { "error.type": "TimeoutException" },
      },
    ];
    const diag4 = pipeline.diagnoseRootCause(toolFault);
    expect(diag4.stage).toBe("STAGE_5_TOOL_EXECUTION");
    expect(diag4.culpritSpanId).toBe("tool_err");

    // 5. Tool output parsing failure
    const outputFault: ObsModule.OpenTelemetrySpan[] = [
      {
        spanId: "parse_err",
        name: "tool.parse_output",
        service: "agent",
        startTimeMs: 100,
        durationMs: 20,
        status: "ERROR",
        attributes: { "error.type": "SyntaxError" },
      },
    ];
    const diag5 = pipeline.diagnoseRootCause(outputFault);
    expect(diag5.stage).toBe("STAGE_6_TOOL_OUTPUT");

    // 6. Egress guardrail block
    const guardFault: ObsModule.OpenTelemetrySpan[] = [
      {
        spanId: "guard_err",
        name: "guardrail.pii_redact",
        service: "security",
        startTimeMs: 100,
        durationMs: 30,
        status: "ERROR",
        attributes: { "error.type": "PolicyViolation" },
      },
    ];
    const diag6 = pipeline.diagnoseRootCause(guardFault);
    expect(diag6.stage).toBe("STAGE_7_GUARDRAIL_EGRESS");
  });

  it("Checkpoint 3: calculates semantic drift and fires threshold alert", () => {
    const baseline = [0.9, 0.1, 0.0];
    const shifted = [0.1, 0.9, 0.0];

    const alert = pipeline.detectSemanticDrift(baseline, shifted, 0.15);
    expect(alert.alertTriggered).toBe(true);
    expect(alert.driftDistance).toBeGreaterThan(0.5);
    expect(alert.recommendation).toContain("Trigger topic re-clustering");

    const stable = pipeline.detectSemanticDrift(baseline, baseline, 0.15);
    expect(stable.alertTriggered).toBe(false);
    expect(stable.driftDistance).toBe(0.0);
  });

  it("Checkpoint 4: exports OTel-shaped spans to a collector and alerts on measured drift", () => {
    const span = (
      spanId: string,
      startTimeMs: number,
      inputTokens: number,
      outputTokens: number,
    ): ObsModule.OpenTelemetrySpan => ({
      spanId,
      name: "chat model",
      service: "llm",
      startTimeMs,
      durationMs: 10,
      status: "OK",
      attributes: {
        "gen_ai.usage.input_tokens": inputTokens,
        "gen_ai.usage.output_tokens": outputTokens,
      },
    });

    const collector = new obsMod.InMemorySpanCollector();
    expect(
      collector.export(
        [span("a", 100, 900, 100), span("b", 150, 950, 50)],
        1000,
      ),
    ).toBe(2);
    expect(collector.getSpans().length).toBe(2);
    expect(collector.getTrace("default").length).toBe(2);
    expect(collector.centroid(100, 200)[0]).toBeGreaterThan(0.9);

    collector.export([{ ...span("c", 250, 100, 900), traceId: "drift" }], 2000);
    expect(collector.getTrace("drift").length).toBe(1);
    const alerts = collector.monitorWindows(100, 0.2);
    expect(alerts.length).toBe(1);
    expect(alerts[0]?.distance).toBeGreaterThan(0.2);
    expect(alerts[0]?.alertTriggered).toBe(true);

    const stable = new obsMod.InMemorySpanCollector();
    stable.export([span("s1", 100, 900, 100), span("s2", 250, 950, 50)]);
    const steadyAlerts = stable.monitorWindows(100, 0.2);
    expect(steadyAlerts.length).toBe(1);
    expect(steadyAlerts[0]?.alertTriggered).toBe(false);
  });

  it("Checkpoint 2: blames the earliest stage, looking at every span", () => {
    const span = (
      spanId: string,
      name: string,
      status: "OK" | "ERROR",
      attributes: Record<string, unknown> = {},
    ): ObsModule.OpenTelemetrySpan => ({
      spanId,
      name,
      service: "s",
      startTimeMs: 0,
      durationMs: 1,
      status,
      attributes,
    });
    const retrieval = span("rag", "rag.search", "OK", {
      "retrieval.hit_count": 0,
    });
    const guard = span("guard", "guardrail.egress", "ERROR");
    expect(pipeline.diagnoseRootCause([guard, retrieval]).culpritSpanId).toBe(
      "rag",
    );
    // The first span of each kind is fine; the second one failed.
    for (const name of ["chat m", "execute_tool t"]) {
      const diag = pipeline.diagnoseRootCause([
        span("first", name, "OK"),
        span("second", name, "ERROR"),
        guard,
      ]);
      expect(diag.culpritSpanId).toBe("second");
    }
    expect(
      pipeline.diagnoseRootCause([
        span("first", "rag.search", "OK", { "retrieval.hit_count": 2 }),
        retrieval,
      ]).culpritSpanId,
    ).toBe("rag");
  });
});
