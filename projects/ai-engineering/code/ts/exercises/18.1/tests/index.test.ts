import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type { ToolCall } from "../../../shared/agents/index.ts";
import type * as Ex181 from "../solution/index.ts";

const { canonicalJson, canonicalizeCall, CycleDetector } =
  await load<typeof Ex181>("index");

describe("Exercise 18.1: Loop and Cycle Detection", () => {
  it("canonicalJson sorts keys regardless of insertion order", () => {
    const objA = { b: 2, a: 1, c: { z: "last", y: "first" } };
    const objB = { a: 1, c: { y: "first", z: "last" }, b: 2 };
    expect(canonicalJson(objA)).toBe(canonicalJson(objB));
    expect(canonicalJson(objA)).toBe(
      '{"a":1,"b":2,"c":{"y":"first","z":"last"}}',
    );
  });

  it("canonicalizeCall normalizes string and object arguments identically", () => {
    const callA: ToolCall = {
      id: "call_1",
      name: "search_docs",
      arguments: { query: "embeddings", limit: 5 },
    };
    const callB: ToolCall = {
      id: "call_2",
      name: "search_docs",
      arguments: '{"limit":5,"query":"embeddings"}',
    };
    expect(canonicalizeCall(callA)).toBe(canonicalizeCall(callB));
    expect(canonicalizeCall(callA)).toBe(
      'search_docs:{"limit":5,"query":"embeddings"}',
    );
  });

  it("detects immediate duplicate tool invocation (period 1)", () => {
    const detector = new CycleDetector();

    const call1: ToolCall = {
      id: "1",
      name: "fetch_data",
      arguments: { id: "item-42" },
    };
    const call2: ToolCall = {
      id: "2",
      name: "fetch_data",
      arguments: { id: "item-42" },
    };

    expect(detector.record(call1).hasCycle).toBe(false);
    const res = detector.record(call2);
    expect(res.hasCycle).toBe(true);
    expect(res.cycleLength).toBe(1);
    expect(res.description).toContain("Immediate duplicate");
  });

  it("detects alternating periodic tool cycles (period 2)", () => {
    const detector = new CycleDetector();

    const callA: ToolCall = {
      id: "1",
      name: "list_files",
      arguments: { path: "/tmp" },
    };
    const callB: ToolCall = {
      id: "2",
      name: "read_file",
      arguments: { path: "/tmp/log.txt" },
    };

    detector.record(callA); // A
    detector.record(callB); // B
    detector.record(callA); // A
    const res = detector.record(callB); // B -> cycle A, B, A, B

    expect(res.hasCycle).toBe(true);
    expect(res.cycleLength).toBe(2);
    expect(res.description).toContain("Periodic tool cycle");
  });

  it("test_agent_stops_on_cycle_detection: stops runaway loop when cycle occurs", () => {
    const detector = new CycleDetector();

    const sequence: ToolCall[] = [
      { id: "1", name: "ping", arguments: { host: "1.1.1.1" } },
      { id: "2", name: "traceroute", arguments: { host: "1.1.1.1" } },
      { id: "3", name: "ping", arguments: { host: "1.1.1.1" } },
      { id: "4", name: "traceroute", arguments: { host: "1.1.1.1" } },
    ];

    let stoppedEarly = false;
    let stepCount = 0;

    for (const call of sequence) {
      stepCount += 1;
      const cycleCheck = detector.record(call);
      if (cycleCheck.hasCycle) {
        stoppedEarly = true;
        break;
      }
    }

    expect(stoppedEarly).toBe(true);
    expect(stepCount).toBe(4);
  });
});
