/**
 * Exercise 30.3 Starter: Deterministic Simulated User Engine for Agent Testing.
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
  _persona: UserPersona,
  _agent: AgentFn,
  _maxRounds = 4,
): Promise<SimulationResult> {
  // TODO: Run simulated multi-turn interaction loop between persona and agent
  return {
    converged: false,
    totalTurns: 0,
    history: [],
  };
}
