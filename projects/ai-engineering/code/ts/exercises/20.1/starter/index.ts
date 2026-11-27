export type AgentRole = "researcher" | "coder" | "reviewer";

export function routeTask(_prompt: string): AgentRole {
  // TODO: Route prompt to "researcher", "coder", or "reviewer"
  return "researcher";
}
