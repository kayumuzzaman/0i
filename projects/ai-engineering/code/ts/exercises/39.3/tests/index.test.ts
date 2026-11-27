import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 39.3: Undo / Compensation Action Rollback Stack", () => {
  it("pushes compensations and unwinds in LIFO order upon failure", () => {
    const stack = new exMod.CompensationStack();
    const state: string[] = [];

    // Step 1: Create user record -> compensate by deleting user
    stack.push("create_user", () => {
      state.push("delete_user_record");
      return "Deleted user record";
    });

    // Step 2: Provision cloud VM -> compensate by terminating VM
    stack.push("provision_vm", () => {
      state.push("terminate_vm_instance");
      return "Terminated VM instance";
    });

    expect(stack.depth).toBe(2);

    const rollbackResult = stack.rollback();
    expect(rollbackResult.rolledBackCount).toBe(2);
    expect(stack.depth).toBe(0);

    // Verify LIFO order: VM terminated first, then user deleted
    expect(state).toEqual(["terminate_vm_instance", "delete_user_record"]);
    expect(rollbackResult.messages[0]).toContain("provision_vm");
    expect(rollbackResult.messages[1]).toContain("create_user");
  });
});
