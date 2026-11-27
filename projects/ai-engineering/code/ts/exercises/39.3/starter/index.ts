/**
 * Exercise 39.3 Starter: Undo / Compensation Action Rollback Stack
 */

export class CompensationStack {
  public rollbackLog: string[] = [];

  push(_actionName: string, _compensate: () => string): void {
    // TODO: Push compensating inverse operation
  }

  get depth(): number {
    return 0;
  }

  rollback(): { rolledBackCount: number; messages: string[] } {
    // TODO: Unwind stack in LIFO order and execute compensation callbacks
    return { rolledBackCount: 0, messages: [] };
  }
}
