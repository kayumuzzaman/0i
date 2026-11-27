/**
 * Exercise 21.2: Dynamic Agent Steering & Tool Registration (Core).
 *
 * Support mid-session user steering and runtime tool registration without
 * destroying execution history or context.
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

  /**
   * Append a steering directive to the active context.
   */
  steer(_directive: string): void {
    // TODO: implement
  }

  /**
   * Register a new tool mid-session so it becomes available for subsequent turns.
   */
  registerTool(_tool: ToolDefinition): void {
    // TODO: implement
  }

  /**
   * Execute one step, taking active directives and available tools into account.
   */
  async step(input: string): Promise<AgentStepResult> {
    this.history.push(input);
    return {
      response: `Processed: ${input}`,
      activeDirectives: [...this.directives],
      availableTools: Array.from(this.tools.keys()),
    };
  }
}
