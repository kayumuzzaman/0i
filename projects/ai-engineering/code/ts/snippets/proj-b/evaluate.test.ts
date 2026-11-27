import { describe, expect, it, vi } from "vitest";

// Offline: the recorded provider is the book's fixture; no key, no network.
describe("Project B · Run it snippet", () => {
  it("prints an accuracy and macro F1 from the held-out slice", async () => {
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
    const accuracy = logs.find((args) => args[0] === "accuracy");
    expect(accuracy).toBeDefined();
    expect(typeof accuracy?.[1]).toBe("number");
    expect(typeof accuracy?.[3]).toBe("number");
  });
});
