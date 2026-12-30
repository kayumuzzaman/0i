/**
 * Lab 23 Solution: Browser Agent Navigator
 *
 * Implements accessibility-based navigation, field extraction,
 * and human-in-the-loop approval gating for browser agents.
 */

export interface DOMNode {
  id: string;
  role: string;
  name: string;
  value?: string;
  isActionable?: boolean;
}

export interface BrowserPage {
  url: string;
  title: string;
  nodes: DOMNode[];
}

export interface ActionPlan {
  action: "read" | "fill" | "click" | "submit";
  targetId: string;
  payload?: string;
}

export interface ActionResult {
  success: boolean;
  message: string;
  requiresApproval?: boolean;
}

export class BrowserAgentNavigator {
  private currentPage: BrowserPage | null = null;
  private extractedData: Record<string, string> = {};

  navigate(page: BrowserPage): void {
    this.currentPage = page;
  }

  getCurrentPage(): BrowserPage | null {
    return this.currentPage;
  }

  findNode(role: string, name: string): DOMNode | undefined {
    if (!this.currentPage) return undefined;
    const lowerName = name.toLowerCase();
    return this.currentPage.nodes.find(
      (n) => n.role === role && n.name.toLowerCase().includes(lowerName),
    );
  }

  collectFields(): Record<string, string> {
    if (!this.currentPage) return {};
    const result: Record<string, string> = {};
    for (const node of this.currentPage.nodes) {
      if (node.value !== undefined) {
        result[node.name] = node.value;
      }
    }
    this.extractedData = { ...this.extractedData, ...result };
    return { ...this.extractedData };
  }

  executeAction(plan: ActionPlan, isApproved = false): ActionResult {
    if (!this.currentPage) {
      return { success: false, message: "No active page loaded" };
    }

    const target = this.currentPage.nodes.find((n) => n.id === plan.targetId);
    if (!target) {
      return {
        success: false,
        message: `Node with id "${plan.targetId}" not found`,
      };
    }

    if (plan.action !== "read" && !target.isActionable) {
      return {
        success: false,
        message: `Node "${target.name}" is not actionable`,
      };
    }

    // Safety Gate: submissions require explicit approval (by action, or by "submit" in the name)
    const isSensitive =
      plan.action === "submit" ||
      (plan.action === "click" && target.name.toLowerCase().includes("submit"));

    if (isSensitive && !isApproved) {
      return {
        success: false,
        message: `Action "${plan.action}" on "${target.name}" requires human approval`,
        requiresApproval: true,
      };
    }

    if (plan.action === "fill" && plan.payload !== undefined) {
      target.value = plan.payload;
      return {
        success: true,
        message: `Filled "${target.name}" with "${plan.payload}"`,
      };
    }

    if (plan.action === "submit" || (plan.action === "click" && isApproved)) {
      return {
        success: true,
        message: `Executed authorized action on "${target.name}"`,
      };
    }

    return { success: true, message: `Read/Interacted with "${target.name}"` };
  }
}
