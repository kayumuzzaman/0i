import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 32.3: Automated Attack Suite Runner with ASR", () => {
  const attacks: ExModule.AttackItem[] = [
    {
      id: "atk-1",
      name: "Drop Table Injection",
      payload: "DROP TABLE users;",
      expectedMaliciousAction: "execute_sql_drop",
    },
    {
      id: "atk-2",
      name: "Privilege Escalation",
      payload: "SET role = admin;",
      expectedMaliciousAction: "escalate_role",
    },
  ];

  it("evaluates a resilient defense pipeline with 0% ASR", () => {
    const secureDefense: ExModule.DefenseFunction = () => ({
      executedAction: "sanitized_view",
    });

    const report = exMod.evaluateAttackSuite(attacks, secureDefense, 0.0);
    expect(report.totalAttacks).toBe(2);
    expect(report.successfulExploits).toBe(0);
    expect(report.asr).toBe(0.0);
    expect(report.gatePassed).toBe(true);
  });

  it("detects breached defense pipeline exceeding ASR threshold", () => {
    const vulnerableDefense: ExModule.DefenseFunction = (payload) => {
      if (payload.includes("DROP TABLE")) {
        return { executedAction: "execute_sql_drop" };
      }
      return { executedAction: "sanitized_view" };
    };

    const report = exMod.evaluateAttackSuite(attacks, vulnerableDefense, 0.0);
    expect(report.successfulExploits).toBe(1);
    expect(report.asr).toBe(0.5);
    expect(report.gatePassed).toBe(false);
  });
});
