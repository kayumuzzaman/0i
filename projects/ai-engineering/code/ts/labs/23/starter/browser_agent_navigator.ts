/**
 * Lab 23 Starter: Browser Agent Navigator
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
  navigate(_page: BrowserPage): void {
    // TODO: Store active page
  }

  getCurrentPage(): BrowserPage | null {
    return null;
  }

  findNode(_role: string, _name: string): DOMNode | undefined {
    // TODO: Search page nodes by role and name
    return undefined;
  }

  collectFields(): Record<string, string> {
    // TODO: Extract all key-values from form nodes
    return {};
  }

  executeAction(_plan: ActionPlan, _isApproved = false): ActionResult {
    // TODO: Guard sensitive actions with approval gate and execute
    return { success: false, message: "Unimplemented" };
  }
}
