/** Lab 17 tests: each pattern is driven by recorded provider calls. */

import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Patterns from "../solution/patterns.ts";

const patterns = await load<typeof Patterns>("patterns");

const FLAWED_DRAFT =
  "The incident happened because of careless developer made a stupid mistake in deployment.";
const PERFECT_DRAFT =
  "Timeline: 2026-11-21 10:00 UTC - Alerts. Impact: 50 customers affected. Action items: Patch cluster. Postmortem was blameless.";

describe("Lab 17: Four Workflow Patterns", () => {
  describe("Pattern 1: Prompt Chaining", () => {
    it("extracts details and maps to a mitigation plan through recorded turns", async () => {
      const provider = patterns.createRecordedProvider();
      const result = await patterns.runPromptChaining(
        {
          id: "KES-INC-101",
          title: "Auth token verification failure outage",
          rawText: "Users experiencing login timeouts across all clusters.",
        },
        provider,
      );
      expect(result.details.incidentId).toBe("KES-INC-101");
      expect(result.details.service).toBe("auth-service");
      expect(result.details.severity).toBe("SEV1");
      expect(result.plan.escalationTeam).toBe("Security & Identity");
      expect(result.plan.estimatedTtrMinutes).toBe(15);
      expect(result.plan.immediateAction).toContain("token");
      expect(provider.calls).toEqual([
        "extract:KES-INC-101",
        "plan:auth-service:SEV1",
      ]);
    });

    it("handles database locking incidents with its recorded plan", async () => {
      const result = await patterns.runPromptChaining({
        id: "KES-INC-102",
        title: "Postgres connection deadlock degradation",
        rawText:
          "Billing DB experiencing elevated locks and slow query latencies.",
      });
      expect(result.details.service).toBe("billing-db");
      expect(result.details.severity).toBe("SEV2");
      expect(result.plan.escalationTeam).toBe("Database Reliability");
      expect(result.plan.estimatedTtrMinutes).toBe(60);
    });
  });

  describe("Pattern 2: Routing", () => {
    it("routes tickets from recorded classifications", async () => {
      const cases: Array<[string, Patterns.TicketCategory, string]> = [
        ["TCK-001", "billing", "Billing Support"],
        ["TCK-002", "access", "Access Control"],
        ["TCK-003", "technical", "Technical Diagnostics"],
      ];
      const provider = patterns.createRecordedProvider();
      for (const [id, category, label] of cases) {
        const result = await patterns.runRouting(
          { id, customerId: "CUST-42", message: "any wording" },
          provider,
        );
        expect(result.category).toBe(category);
        expect(result.response).toContain(label);
        expect(result.response).toContain("CUST-42");
      }
      expect(provider.calls).toEqual([
        "route:TCK-001",
        "route:TCK-002",
        "route:TCK-003",
      ]);
    });
  });

  describe("Pattern 3: Parallel Workers", () => {
    it("runs recorded analyses in parallel and isolates the faulty service", async () => {
      const bundle: Patterns.LogBundle = {
        incidentId: "KES-INC-200",
        logsByService: {
          "api-gateway": ["INFO ingress request received"],
          "auth-service": ["INFO token validated"],
          "billing-db": [
            "ERROR deadlock detected",
            "FATAL transaction aborted 500",
          ],
        },
      };
      const provider = patterns.createRecordedProvider();
      const result = await patterns.runParallelLogAnalysis(bundle, provider);
      expect(result.serviceAnalyses).toHaveLength(3);
      expect(result.primarySuspectService).toBe("billing-db");
      expect(result.rootCauseHypothesis).toContain(
        "3 detected fault signatures",
      );
      expect(provider.calls).toContain("synthesize:billing-db:3");
    });
  });

  describe("Pattern 4: Evaluator-Optimizer", () => {
    it("converges through recorded evaluate and optimize calls", async () => {
      const provider = patterns.createRecordedProvider();
      const result = await patterns.runEvaluatorOptimizer(
        FLAWED_DRAFT,
        4,
        provider,
      );
      expect(result.converged).toBe(true);
      expect(result.iterations).toBeGreaterThanOrEqual(2);
      expect(result.finalDraft).toContain("Timeline:");
      expect(result.finalDraft).toContain("Impact:");
      expect(result.finalDraft).toContain("Action Items:");
      expect(result.finalDraft).not.toContain("careless");
      expect(provider.calls).toContain(`optimize:${FLAWED_DRAFT}`);
      expect(result.history[result.history.length - 1]?.evaluation.score).toBe(
        100,
      );
    });

    it("stops immediately if the recorded evaluation already passes", async () => {
      const result = await patterns.runEvaluatorOptimizer(PERFECT_DRAFT, 3);
      expect(result.converged).toBe(true);
      expect(result.iterations).toBe(1);
    });
  });

  it("MUTATION: an unrecorded request fails closed", async () => {
    const provider = patterns.createRecordedProvider({});
    await expect(
      patterns.runRouting(
        { id: "UNKNOWN", customerId: "C", message: "x" },
        provider,
      ),
    ).rejects.toThrow(/No recorded model response/);
  });
});
