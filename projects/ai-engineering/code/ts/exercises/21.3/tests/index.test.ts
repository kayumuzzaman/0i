import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 21.3: Compensating Transactions (Saga Workflow)", () => {
  it("executes all steps cleanly when no errors occur", async () => {
    const workflow = new ex.SagaWorkflow();
    const trail: string[] = [];

    workflow
      .addStep({
        name: "create_bucket",
        execute: () => {
          trail.push("exec:create_bucket");
          return "bucket-1";
        },
        compensate: (b) => {
          trail.push(`undo:create_bucket:${b}`);
        },
      })
      .addStep({
        name: "upload_artifacts",
        execute: () => {
          trail.push("exec:upload_artifacts");
          return "art-1";
        },
        compensate: (a) => {
          trail.push(`undo:upload_artifacts:${a}`);
        },
      });

    const result = await workflow.run();
    expect(result.success).toBe(true);
    expect(result.executedSteps).toEqual(["create_bucket", "upload_artifacts"]);
    expect(result.compensatedSteps).toEqual([]);
    expect(trail).toEqual(["exec:create_bucket", "exec:upload_artifacts"]);
  });

  it("rolls back completed steps in reverse order upon step failure", async () => {
    const workflow = new ex.SagaWorkflow();
    const trail: string[] = [];

    workflow
      .addStep({
        name: "allocate_ip",
        execute: () => {
          trail.push("exec:allocate_ip");
          return "10.0.0.42";
        },
        compensate: (ip) => {
          trail.push(`undo:allocate_ip:${ip}`);
        },
      })
      .addStep({
        name: "provision_db",
        execute: () => {
          trail.push("exec:provision_db");
          return "db-cluster-1";
        },
        compensate: (db) => {
          trail.push(`undo:provision_db:${db}`);
        },
      })
      .addStep({
        name: "attach_volume",
        execute: () => {
          trail.push("exec:attach_volume");
          throw new Error("Volume quota exceeded");
        },
        compensate: () => {
          trail.push("undo:attach_volume");
        },
      });

    const result = await workflow.run();
    expect(result.success).toBe(false);
    expect(result.error).toBe("Volume quota exceeded");
    expect(result.executedSteps).toEqual(["allocate_ip", "provision_db"]);
    expect(result.compensatedSteps).toEqual(["provision_db", "allocate_ip"]);
    expect(trail).toEqual([
      "exec:allocate_ip",
      "exec:provision_db",
      "exec:attach_volume",
      "undo:provision_db:db-cluster-1",
      "undo:allocate_ip:10.0.0.42",
    ]);
  });
});
