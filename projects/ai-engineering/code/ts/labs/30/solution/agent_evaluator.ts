/**
 * Lab 30 Solution: Multi-Trial Agent Evaluation & Simulated User Reliability.
 */

export interface SimulatedUserPersona {
  userId: string;
  name: string;
  inquiry: string;
  expectedResolution: string;
  clarificationResponses: Record<string, string>;
}

export interface AgentTurn {
  turnIndex: number;
  role: "user" | "agent";
  message: string;
  toolCalls?: Array<{ tool: string; args: Record<string, unknown> }>;
}

export interface TrialTranscript {
  trialId: string;
  personaId: string;
  turns: AgentTurn[];
  resolved: boolean;
  loopDetected: boolean;
  totalTurns: number;
}

export interface MultiTrialReport {
  totalTrials: number;
  successCount: number;
  loopCount: number;
  passAtK: number;
  passPowerK: number;
}

export class AgentSimulator {
  /** Seeded LCG state: the same seed reproduces the same trial outcomes. */
  private state: number;

  constructor(seed = 42) {
    this.state = seed >>> 0;
  }

  private uniform(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 0x1_0000_0000;
  }

  public async simulateSession(
    persona: SimulatedUserPersona,
    maxTurns = 5,
    successProbability = 1.0,
  ): Promise<TrialTranscript> {
    const turns: AgentTurn[] = [];
    let resolved = false;
    let loopDetected = false;

    // Turn 1: User sends initial inquiry
    turns.push({ turnIndex: 1, role: "user", message: persona.inquiry });

    const toolHistory: string[] = [];

    for (let t = 2; t <= maxTurns + 1; t++) {
      if (t === 2) {
        // Agent calls search_docs
        const tool = "search_docs";
        toolHistory.push(`${tool}:pool_limits`);
        turns.push({
          turnIndex: t,
          role: "agent",
          message: "Searching documentation for your issue.",
          toolCalls: [{ tool, args: { query: "connection pool limits" } }],
        });
      } else if (t === 3) {
        // User clarification or confirmation
        turns.push({
          turnIndex: t,
          role: "user",
          message: persona.clarificationResponses.pool_size || "Standard tier",
        });
      } else if (t === 4) {
        // The agent resolves only when a seeded, reproducible trial succeeds.
        // successProbability=1 keeps the default deterministic; a lower value
        // produces genuine pass@k / pass^k variance across repeated trials.
        if (this.uniform() < successProbability) {
          const tool = "draft_ticket";
          toolHistory.push(`${tool}:pool_upgrade`);
          turns.push({
            turnIndex: t,
            role: "agent",
            message: `I have prepared a ticket to update the pool size. ${persona.expectedResolution}`,
            toolCalls: [{ tool, args: { action: "upgrade_pool" } }],
          });
          resolved = true;
        } else {
          turns.push({
            turnIndex: t,
            role: "agent",
            message:
              "I could not confirm a safe remediation; escalating for review.",
          });
        }
        break;
      }
    }

    // Check for repetitive loops (same tool call signature >= 3 times)
    const counts: Record<string, number> = {};
    for (const h of toolHistory) {
      const count = (counts[h] ?? 0) + 1;
      counts[h] = count;
      if (count >= 3) {
        loopDetected = true;
        break;
      }
    }

    return {
      trialId: `trial_${persona.userId}`,
      personaId: persona.userId,
      turns,
      resolved,
      loopDetected,
      totalTurns: turns.length,
    };
  }
}

export function evaluateAgentReliability(
  transcripts: TrialTranscript[],
  k: number,
): MultiTrialReport {
  const total = transcripts.length;
  if (total === 0 || k <= 0) {
    return {
      totalTrials: 0,
      successCount: 0,
      loopCount: 0,
      passAtK: 0,
      passPowerK: 0,
    };
  }

  const successCount = transcripts.filter(
    (t) => t.resolved && !t.loopDetected,
  ).length;
  const loopCount = transcripts.filter((t) => t.loopDetected).length;
  const p = successCount / total;

  const passAtK = 1.0 - (1.0 - p) ** k;
  const passPowerK = p ** k; // predicted from p: assumes independent attempts

  return {
    totalTrials: total,
    successCount,
    loopCount,
    passAtK: Math.round(passAtK * 100) / 100,
    passPowerK: Math.round(passPowerK * 100) / 100,
  };
}

export interface ReliabilityExperiment {
  transcripts: TrialTranscript[];
  report: MultiTrialReport;
}

/**
 * Runs genuinely repeated, seeded trials. Outcomes come from the agent's
 * per-trial seeded decision, not from an authored success rate; pass@k and
 * pass^k are then computed from the observed outcomes.
 */
export async function runReliabilityTrials(
  personas: SimulatedUserPersona[],
  trialsPerPersona: number,
  seed: number,
  successProbability: number,
  k: number,
): Promise<ReliabilityExperiment> {
  const simulator = new AgentSimulator(seed);
  const transcripts: TrialTranscript[] = [];
  for (let trial = 0; trial < trialsPerPersona; trial++) {
    for (const persona of personas) {
      transcripts.push(
        await simulator.simulateSession(persona, 5, successProbability),
      );
    }
  }
  return { transcripts, report: evaluateAgentReliability(transcripts, k) };
}
