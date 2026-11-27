// Appendix F interview drill: when to hand a conversation to a human. The
// region below is the snippet shown in the book; the export line is not shown.
// #region handover
type Reason = "user_requested" | "low_confidence" | "frustration";
type Turn = { userQuery: string; confidence: number; frustrated: boolean };
type Decision = { escalate: boolean; reason?: Reason };
const HUMAN_WORDS = ["human", "agent", "representative", "operator"];

function handover(history: Turn[], current: Turn, threshold = 0.65): Decision {
  if (
    HUMAN_WORDS.some((word) => current.userQuery.toLowerCase().includes(word))
  ) {
    return { escalate: true, reason: "user_requested" };
  }
  if (current.frustrated) return { escalate: true, reason: "frustration" };
  const recent = history.slice(-2);
  if (
    recent.length === 2 &&
    recent.every((turn) => turn.confidence < threshold)
  ) {
    return { escalate: true, reason: "low_confidence" };
  }
  return { escalate: false };
}

// #endregion handover

export type { Decision, Reason, Turn };
export { HUMAN_WORDS, handover };
