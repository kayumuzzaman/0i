// Appendix F interview drill: when to hand a conversation to a human. The
// region below is the snippet shown in the book; the export line is not shown.
// #region handover
type Reason = "user_requested" | "low_confidence" | "frustration";
type Turn = { userQuery: string; confidence: number; frustrated: boolean };
type Decision = { escalate: boolean; reason?: Reason };
// Match a request for a person. "agent" alone also appears in "user agent".
const HUMAN_REQUEST = [
  /\b(talk|speak|chat) (to|with) ((a|an|the) )?((real|live|human) )?(human|person|agent|representative|operator|someone)\b/i,
  /\b(transfer|connect) me to ((a|an) )?((real|live|human) )?(human|person|agent|representative|operator)\b/i,
  /\b(want|need) (a )?((real|live) )?(human|person|representative|operator)\b/i,
  /\b(real|live) (person|human)\b|\b(human|live) agent\b/i,
  /^\W*(human|agent|representative|operator)(,? please)?\W*$/i,
];

function handover(history: Turn[], current: Turn, threshold = 0.65): Decision {
  if (HUMAN_REQUEST.some((pattern) => pattern.test(current.userQuery))) {
    return { escalate: true, reason: "user_requested" };
  }
  if (current.frustrated) return { escalate: true, reason: "frustration" };
  // The current turn counts too: otherwise the handover comes one turn late.
  const recent = [...history, current].slice(-2);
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
export { HUMAN_REQUEST, handover };
