/**
 * Exercise 30.3 Solution: Deterministic Simulated User Engine for Agent Testing.
 */

export interface UserPersona {
  personaId: string;
  goal: string;
  initialQuery: string;
  answers: Record<string, string>;
  expectedResult: string;
}

export interface ConversationTurn {
  role: "user" | "agent";
  content: string;
}

export interface SimulationResult {
  converged: boolean;
  totalTurns: number;
  history: ConversationTurn[];
}

export type AgentFn = (history: ConversationTurn[]) => Promise<string> | string;

export async function runUserSimulation(
  persona: UserPersona,
  agent: AgentFn,
  maxRounds = 4,
): Promise<SimulationResult> {
  const history: ConversationTurn[] = [
    { role: "user", content: persona.initialQuery },
  ];

  let converged = false;

  for (let round = 1; round <= maxRounds; round++) {
    const agentReply = await agent(history);
    history.push({ role: "agent", content: agentReply });

    // Check if agent solved the user's goal
    if (
      agentReply.toLowerCase().includes(persona.expectedResult.toLowerCase()) ||
      agentReply.includes("[RESOLVED]")
    ) {
      converged = true;
      history.push({ role: "user", content: "[SATISFIED] Problem solved." });
      break;
    }

    if (round === maxRounds) {
      history.push({ role: "user", content: "[ABORT] Max rounds exceeded." });
      break;
    }

    // Check if agent asked for information the user knows
    let replied = false;
    for (const [key, answer] of Object.entries(persona.answers)) {
      if (agentReply.toLowerCase().includes(key.toLowerCase())) {
        history.push({ role: "user", content: answer });
        replied = true;
        break;
      }
    }

    if (!replied) {
      history.push({
        role: "user",
        content: "I do not have additional details on that.",
      });
    }
  }

  return {
    converged,
    totalTurns: history.length,
    history,
  };
}
