/**
 * Exercise 21.3: Compensating Transactions (Saga / Undo) (Stretch).
 *
 * Implement a workflow engine that rolls back completed side-effects in
 * reverse order if a multi-step operation fails.
 */

export interface SagaStep<T = unknown> {
  name: string;
  execute: () => Promise<T> | T;
  compensate: (result: T) => Promise<void> | void;
}

export interface SagaResult {
  success: boolean;
  executedSteps: string[];
  compensatedSteps: string[];
  error?: string;
}

export class SagaWorkflow {
  private steps: SagaStep[] = [];

  addStep(step: SagaStep): this {
    this.steps.push(step);
    return this;
  }

  async run(): Promise<SagaResult> {
    // TODO: Execute steps in sequence. If a step fails, run compensation
    // for all previously succeeded steps in reverse order.
    return {
      success: true,
      executedSteps: [],
      compensatedSteps: [],
    };
  }
}
