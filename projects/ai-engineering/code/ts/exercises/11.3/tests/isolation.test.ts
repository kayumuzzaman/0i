import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { MemoryScope } = await load<typeof Solution>("index");

describe("the isolation layer keeps the scopes apart", () => {
  it("stores a fact under its scope and reads it back there", () => {
    const store = new MemoryScope();
    const memory = store.remember(
      "invoices",
      "sam",
      "Prefers invoices by email.",
      "semantic",
    );
    expect(memory.id).toBe("mem-1");
    expect(memory.createdAt).toBe("2026-11-21");
    expect(memory.scope).toBe("invoices");
    expect(
      store.recall("invoices", "sam", "invoices").map((m) => m.text),
    ).toEqual(["Prefers invoices by email."]);
  });

  it("does not let one task read another task's facts", () => {
    const store = new MemoryScope();
    store.remember("invoices", "sam", "Prefers invoices by email.", "semantic");
    store.remember("recruiting", "sam", "Prefers a video call.", "semantic");

    // Same user, same query, different scope: nothing comes back.
    expect(store.recall("recruiting", "sam", "invoices")).toEqual([]);
    expect(store.recall("invoices", "sam", "video")).toEqual([]);
    // An empty query does not cross the boundary either.
    expect(store.recall("recruiting", "sam", "").map((m) => m.text)).toEqual([
      "Prefers a video call.",
    ]);
  });

  it("keeps two scopes for the same user apart in the list too", () => {
    const store = new MemoryScope();
    store.remember("invoices", "sam", "Invoice 41 was late.", "episodic");
    store.remember("recruiting", "sam", "Interview on Tuesday.", "episodic");
    expect(store.list("invoices", "sam").map((m) => m.text)).toEqual([
      "Invoice 41 was late.",
    ]);
    expect(store.list("recruiting", "sam").map((m) => m.text)).toEqual([
      "Interview on Tuesday.",
    ]);
  });

  it("names the scopes it holds, sorted", () => {
    const store = new MemoryScope();
    store.remember("recruiting", "sam", "Interview on Tuesday.", "episodic");
    store.remember("invoices", "sam", "Invoice 41 was late.", "episodic");
    store.remember("invoices", "alex", "Invoice 42 was late.", "episodic");
    expect(store.scopes()).toEqual(["invoices", "recruiting"]);
  });

  it("does not let one task forget another task's fact", () => {
    const store = new MemoryScope();
    const memory = store.remember(
      "invoices",
      "sam",
      "Prefers invoices by email.",
      "semantic",
    );
    expect(store.forget("recruiting", "sam", memory.id)).toBe(false);
    expect(store.list("invoices", "sam")).toHaveLength(1);
    expect(store.forget("invoices", "sam", memory.id)).toBe(true);
    expect(store.list("invoices", "sam")).toEqual([]);
    // Forgetting it twice returns False the second time.
    expect(store.forget("invoices", "sam", memory.id)).toBe(false);
  });

  it("does not let one task forget another user's fact", () => {
    const store = new MemoryScope();
    const memory = store.remember(
      "invoices",
      "sam",
      "Prefers invoices by email.",
      "semantic",
    );
    expect(store.forget("invoices", "alex", memory.id)).toBe(false);
    expect(store.list("invoices", "sam")).toHaveLength(1);
  });
});

describe("the isolation layer refuses bad input", () => {
  it("rejects a blank scope, user, fact or kind", () => {
    const store = new MemoryScope();
    expect(() => store.remember("", "sam", "A fact.", "semantic")).toThrow(
      RangeError,
    );
    expect(() => store.remember("   ", "sam", "A fact.", "semantic")).toThrow(
      RangeError,
    );
    expect(() => store.remember("invoices", "", "A fact.", "semantic")).toThrow(
      RangeError,
    );
    expect(() => store.remember("invoices", "sam", "  ", "semantic")).toThrow(
      RangeError,
    );
    expect(() =>
      store.remember("invoices", "sam", "A fact.", "nonsense"),
    ).toThrow(RangeError);
  });

  it("counts the ids across every scope", () => {
    const store = new MemoryScope();
    expect(store.remember("a", "sam", "One.", "semantic").id).toBe("mem-1");
    expect(store.remember("b", "sam", "Two.", "semantic").id).toBe("mem-2");
    expect(store.remember("a", "sam", "Three.", "semantic").id).toBe("mem-3");
  });
});
