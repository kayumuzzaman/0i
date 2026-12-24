import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 31.2: 7-Stage Root-Cause Diagnostic Classifier", () => {
  it("diagnoses retrieval stage failure", () => {
    const spans: ExModule.SpanRecord[] = [
      {
        spanId: "r1",
        name: "rag.query",
        status: "OK",
        attributes: { hits: 0 },
      },
    ];
    const report = exMod.classifyRootCause(spans);
    expect(report.stage).toBe("STAGE_2_RETRIEVAL");
    expect(report.culpritSpanId).toBe("r1");
  });

  it("diagnoses tool execution and egress guardrail stages", () => {
    const toolSpans: ExModule.SpanRecord[] = [
      {
        spanId: "t1",
        name: "execute_tool action",
        status: "ERROR",
        attributes: { "error.type": "Timeout" },
      },
    ];
    expect(exMod.classifyRootCause(toolSpans).stage).toBe(
      "STAGE_5_TOOL_EXECUTION",
    );

    const guardSpans: ExModule.SpanRecord[] = [
      {
        spanId: "g1",
        name: "guardrail.verify",
        status: "ERROR",
        attributes: { "error.type": "PIIBlock" },
      },
    ];
    expect(exMod.classifyRootCause(guardSpans).stage).toBe(
      "STAGE_7_GUARDRAIL_EGRESS",
    );
  });

  it("blames the earliest stage in pipeline order", () => {
    const span = (
      spanId: string,
      name: string,
      status: "OK" | "ERROR" = "ERROR",
      attributes: Record<string, unknown> = {},
    ): ExModule.SpanRecord => ({ spanId, name, status, attributes });
    const retrieval = span("r1", "rag.query", "OK", { hits: 0 });
    const context = span("c1", "chat m", "OK", { tokens: 40_000 });
    const model = span("m1", "chat m");
    const tool = span("t1", "execute_tool a");
    const parse = span("p1", "tool.parse_output");
    const guard = span("g1", "guardrail.verify");
    // Listed downstream first: the order of the stages decides, not the list.
    const all = [guard, parse, tool, model, context, retrieval];
    const stages = all.map((_, i) => exMod.classifyRootCause(all.slice(i)));
    expect(stages.map((r) => r.stage)).toEqual([
      "STAGE_2_RETRIEVAL",
      "STAGE_2_RETRIEVAL",
      "STAGE_2_RETRIEVAL",
      "STAGE_2_RETRIEVAL",
      "STAGE_2_RETRIEVAL",
      "STAGE_2_RETRIEVAL",
    ]);
    const without = (list: ExModule.SpanRecord[]) =>
      exMod.classifyRootCause(list).stage;
    expect(without([guard, parse, tool, model, context])).toBe(
      "STAGE_3_PROMPT_CONTEXT",
    );
    expect(without([guard, parse, tool, model])).toBe(
      "STAGE_4_MODEL_INFERENCE",
    );
    expect(without([guard, parse, tool])).toBe("STAGE_5_TOOL_EXECUTION");
    expect(without([guard, parse])).toBe("STAGE_6_TOOL_OUTPUT");
  });
});
