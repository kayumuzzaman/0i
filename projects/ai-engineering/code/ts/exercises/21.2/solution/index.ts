/**
 * Exercise 21.2 Solution: Dynamic Agent Steering & Tool Registration (Core).
 */

import type { ToolDefinition } from "../../../shared/agents/index.ts";

export interface AgentStepResult {
  response: string;
  activeDirectives: string[];
  availableTools: string[];
}

export class SteerableAgentSession {
  private history: string[] = [];
  private directives: string[] = [];
  private tools: Map<string, ToolDefinition> = new Map();

  constructor(initialTools: ToolDefinition[] = []) {
    for (const tool of initialTools) {
      this.tools.set(tool.name, tool);
    }
  }

  steer(directive: string): void {
    if (directive.trim()) {
      this.directives.push(directive.trim());
    }
  }

  registerTool(tool: ToolDefinition): void {
    this.tools.set(tool.name, tool);
  }

  async step(input: string): Promise<AgentStepResult> {
    this.history.push(input);
    const directiveContext =
      this.directives.length > 0
        ? ` [Guided by: ${this.directives.join("; ")}]`
        : "";

    return {
      response: `Processed: ${input}${directiveContext}`,
      activeDirectives: [...this.directives],
      availableTools: Array.from(this.tools.keys()),
    };
  }
}
