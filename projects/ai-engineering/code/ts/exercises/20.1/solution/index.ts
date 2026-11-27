export type AgentRole = "researcher" | "coder" | "reviewer";

export function routeTask(prompt: string): AgentRole {
  const lower = prompt.toLowerCase();
  if (
    lower.includes("code") ||
    lower.includes("implement") ||
    lower.includes("fix") ||
    lower.includes("bug")
  ) {
    return "coder";
  }
  if (
    lower.includes("review") ||
    lower.includes("audit") ||
    lower.includes("verify") ||
    lower.includes("check")
  ) {
    return "reviewer";
  }
  return "researcher";
}
