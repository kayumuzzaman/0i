export function requiresApproval(
  actionType: string,
  _targetRole: string,
  targetName: string,
): boolean {
  const sensitiveActions = ["submit", "delete", "purchase", "transfer"];
  if (sensitiveActions.includes(actionType.toLowerCase())) {
    return true;
  }

  const sensitiveKeywords = [
    "submit",
    "confirm",
    "pay",
    "delete",
    "transfer",
    "buy",
  ];
  const lowerName = targetName.toLowerCase();
  return sensitiveKeywords.some((kw) => lowerName.includes(kw));
}
