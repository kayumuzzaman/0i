import { describe, expect, it, vi } from "vitest";

// Offline: the recorded provider and the shipped corpus are book fixtures.
describe("Project C · Run it snippet", () => {
  it("answers a held-out question with citations and recommendations", async () => {
    const logs: unknown[][] = [];
    const spy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => {
        logs.push(args);
      });
    try {
      await import("./evaluate.ts");
    } finally {
      spy.mockRestore();
    }
    expect(logs.length).toBe(3);
    expect(typeof logs[0]?.[0]).toBe("string");
    expect(Array.isArray(logs[1]?.[0])).toBe(true);
    expect(Array.isArray(logs[2]?.[0])).toBe(true);
  });
});
