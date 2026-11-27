/** Exercise 17.1: assertions derive from recorded fixtures, not keyword rules. */

import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const target = await load<typeof Index>("index");

describe("Exercise 17.1: confidence-based routing on a recorded seam", () => {
  it("routes from the recorded item even when the query text is meaningless", async () => {
    const recorded = target.RECORDED_ROUTES.Q1;
    const provider = target.createRecordedRouteProvider();
    const decision = await target.routeQuery(
      { id: "Q1", query: "unrelated wording that matches no keyword" },
      0.75,
      provider,
    );
    expect(provider.calls).toContain("Q1");
    expect(decision.route).toBe(recorded.route);
    expect(decision.confidence).toBe(recorded.confidence);
    expect(decision.routedTo).toBe(recorded.handler);
  });

  it("applies the confidence gate using the recorded value", async () => {
    const security = target.RECORDED_ROUTES.Q2;
    const decision = await target.routeQuery(
      { id: "Q2", query: "anything" },
      0.75,
    );
    expect(decision.route).toBe(security.route);
    expect(decision.routedTo).toBe(security.handler);

    const weak = await target.routeQuery({ id: "Q3", query: "anything" }, 0.75);
    expect(weak.route).toBe("human_triage");
    expect(weak.routedTo).toBe(target.RECORDED_ESCALATION.handler);
    expect(weak.reasoning).toBe(target.RECORDED_ESCALATION.reason);
  });

  it("respects a higher threshold without changing the recorded item", async () => {
    const strict = await target.routeQuery(
      { id: "Q4", query: "anything" },
      0.95,
    );
    expect(strict.route).toBe("human_triage");
    expect(strict.confidence).toBe(target.RECORDED_ROUTES.Q4.confidence);
  });

  it("summarises a batch from its recorded decisions", async () => {
    const items = ["B1", "B2", "B3", "B4"].map((id) => ({
      id,
      query: `query ${id}`,
    }));
    const summary = await target.routeBatch(items, 0.75);
    const expectedConfidence =
      items.reduce(
        (sum, item) => sum + target.RECORDED_ROUTES[item.id].confidence,
        0,
      ) / items.length;
    expect(summary.total).toBe(4);
    expect(summary.automatedCount).toBe(3);
    expect(summary.escalatedCount).toBe(1);
    expect(summary.averageConfidence).toBe(
      Number(expectedConfidence.toFixed(4)),
    );
    expect(summary.decisions).toHaveLength(4);
  });

  it("MUTATION: changing a recorded route changes the decision", async () => {
    const original = target.RECORDED_ROUTES.Q2;
    const mutated = {
      ...original,
      route: "billing" as const,
      handler: "billing_handler",
    };
    const provider = target.createRecordedRouteProvider({ Q2: mutated });
    const decision = await target.routeQuery(
      { id: "Q2", query: "anything" },
      0.75,
      provider,
    );
    expect(decision.route).toBe(mutated.route);
    expect(decision.routedTo).toBe(mutated.handler);
    expect(decision.route).not.toBe(original.route);
  });

  it("fails closed for an unrecorded query id", async () => {
    await expect(
      target.routeQuery({ id: "UNKNOWN", query: "anything" }, 0.75),
    ).rejects.toThrow(/No recorded route/);
  });
});
