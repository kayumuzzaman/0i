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
});
