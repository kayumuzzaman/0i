/**
 * Exercise 21.3 Solution: Compensating Transactions (Saga / Undo) (Stretch).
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
    const executed: { step: SagaStep; result: unknown }[] = [];
    const compensatedSteps: string[] = [];

    for (const step of this.steps) {
      try {
        const result = await step.execute();
        executed.push({ step, result });
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : String(err);

        // Roll back in reverse order (LIFO)
        for (let i = executed.length - 1; i >= 0; i--) {
          const item = executed[i];
          try {
            await item.step.compensate(item.result);
            compensatedSteps.push(item.step.name);
          } catch (compErr) {
            console.error(
              `Compensation failed for ${item.step.name}:`,
              compErr,
            );
          }
        }

        return {
          success: false,
          executedSteps: executed.map((e) => e.step.name),
          compensatedSteps,
          error: errorMessage,
        };
      }
    }

    return {
      success: true,
      executedSteps: executed.map((e) => e.step.name),
      compensatedSteps: [],
    };
  }
}
