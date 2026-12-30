import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/browser_agent_navigator.ts";

const labMod = await load<typeof LabModule>("browser_agent_navigator");

describe("Lab 23: Browser Agent Navigator", () => {
  const samplePage: LabModule.BrowserPage = {
    url: "https://kestrel.internal/admin/settings",
    title: "Admin Settings",
    nodes: [
      {
        id: "node-1",
        role: "heading",
        name: "System Config",
        isActionable: false,
      },
      {
        id: "node-2",
        role: "textbox",
        name: "Cluster Name",
        value: "us-east-prod",
        isActionable: true,
      },
      {
        id: "node-3",
        role: "textbox",
        name: "Max Replicas",
        value: "10",
        isActionable: true,
      },
      {
        id: "node-4",
        role: "button",
        name: "Submit Changes",
        isActionable: true,
      },
    ],
  };

  it("Checkpoint 1: parses page structure and finds accessibility nodes", () => {
    const nav = new labMod.BrowserAgentNavigator();
    nav.navigate(samplePage);

    expect(nav.getCurrentPage()?.title).toBe("Admin Settings");
    const heading = nav.findNode("heading", "System Config");
    expect(heading?.id).toBe("node-1");

    const input = nav.findNode("textbox", "Cluster");
    expect(input?.id).toBe("node-2");
    expect(input?.value).toBe("us-east-prod");
  });

  it("Checkpoint 2: collects information and fills fields safely", () => {
    const nav = new labMod.BrowserAgentNavigator();
    nav.navigate(samplePage);

    const fields = nav.collectFields();
    expect(fields["Cluster Name"]).toBe("us-east-prod");
    expect(fields["Max Replicas"]).toBe("10");

    const fillRes = nav.executeAction({
      action: "fill",
      targetId: "node-3",
      payload: "25",
    });
    expect(fillRes.success).toBe(true);
    expect(nav.collectFields()["Max Replicas"]).toBe("25");

    // A heading is not actionable, so filling it is refused and changes nothing.
    const refused = nav.executeAction({
      action: "fill",
      targetId: "node-1",
      payload: "Owned",
    });
    expect(refused.success).toBe(false);
    expect(nav.collectFields()["System Config"]).toBeUndefined();
  });

  it("Checkpoint 3: blocks sensitive submission actions until human approves", () => {
    const nav = new labMod.BrowserAgentNavigator();
    nav.navigate(samplePage);

    // Unapproved attempt
    const submitBlocked = nav.executeAction(
      { action: "submit", targetId: "node-4" },
      false,
    );
    expect(submitBlocked.success).toBe(false);
    expect(submitBlocked.requiresApproval).toBe(true);
    expect(submitBlocked.message).toContain("requires human approval");

    // Approved attempt
    const submitAllowed = nav.executeAction(
      { action: "submit", targetId: "node-4" },
      true,
    );
    expect(submitAllowed.success).toBe(true);
    expect(submitAllowed.message).toContain("Executed authorized action");
  });
});
