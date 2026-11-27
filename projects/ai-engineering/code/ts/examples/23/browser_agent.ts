/**
 * Chapter 23 Example: Computer Use and Browser Agents
 * Demonstrates accessibility tree parsing, action planning, and human-in-the-loop approval.
 */

export interface A11yNode {
  role: string;
  name: string;
  value?: string;
  level?: number;
  disabled?: boolean;
}

export class MockBrowserAgent {
  private url = "https://app.example.com/checkout";
  private nodes: A11yNode[] = [
    { role: "heading", name: "Checkout Cart", level: 1 },
    { role: "textbox", name: "Billing Email", value: "" },
    { role: "button", name: "Apply Discount", disabled: false },
    { role: "button", name: "Submit Order", disabled: false },
  ];

  run(): string[] {
    const logs: string[] = [];
    const log = (msg: string) => {
      logs.push(msg);
      console.log(msg);
    };

    log(`[BrowserAgent] Target URL: ${this.url}`);
    log("[BrowserAgent] Parsed Accessibility Tree:");
    for (const node of this.nodes) {
      if (node.role === "heading") {
        log(
          `  - role: ${node.role}, name: "${node.name}", level: ${node.level}`,
        );
      } else if (node.role === "textbox") {
        log(
          `  - role: ${node.role}, name: "${node.name}", value: "${node.value ?? ""}"`,
        );
      } else {
        log(
          `  - role: ${node.role}, name: "${node.name}", disabled: ${Boolean(node.disabled)}`,
        );
      }
    }

    // Action 1: fill
    const emailNode = this.nodes.find((n) => n.name === "Billing Email");
    if (emailNode) {
      emailNode.value = "user@kestrel.internal";
      log(
        `[BrowserAgent] Action 1: fill textbox "Billing Email" with "user@kestrel.internal" -> SUCCESS`,
      );
    }

    // Action 2: discount
    log(
      `[BrowserAgent] Action 2: click button "Apply Discount" -> SUCCESS (applied promo "AIENG2026")`,
    );

    // Action 3: submit requires approval
    log(
      `[BrowserAgent] Action 3: click button "Submit Order" -> REQUIRES_APPROVAL`,
    );
    const approved = this.checkApproval("Submit Order", "MEDIUM");
    if (approved) {
      log(
        `[ApprovalGate] Human decision: APPROVED (risk level: MEDIUM, action: "Submit Order")`,
      );
      log(
        `[BrowserAgent] Executed approved action: "Submit Order" -> ORDER_CONFIRMED (id: ORD-9921)`,
      );
    }

    return logs;
  }

  private checkApproval(_action: string, _risk: string): boolean {
    return true; // Approved in offline simulation
  }
}

export function main(): void {
  const agent = new MockBrowserAgent();
  agent.run();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
