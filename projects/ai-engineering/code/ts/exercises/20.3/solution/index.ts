export interface AgentVote {
  agent: string;
  decision: "approve" | "reject" | "abstain";
  reasoning?: string;
}

export interface ConsensusResult {
  approved: boolean;
  approvals: number;
  rejections: number;
  abstentions: number;
  ratio: number;
}

export function evaluateConsensus(
  votes: AgentVote[],
  threshold = 0.5,
): ConsensusResult {
  let approvals = 0;
  let rejections = 0;
  let abstentions = 0;

  for (const v of votes) {
    if (v.decision === "approve") {
      approvals++;
    } else if (v.decision === "reject") {
      rejections++;
    } else {
      abstentions++;
    }
  }

  const active = approvals + rejections;
  const ratio = active > 0 ? approvals / active : 0;
  const approved = active > 0 && ratio >= threshold;

  return {
    approved,
    approvals,
    rejections,
    abstentions,
    ratio: Math.round(ratio * 100) / 100,
  };
}
