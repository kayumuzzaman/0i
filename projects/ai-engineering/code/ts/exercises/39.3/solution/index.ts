/**
 * Exercise 39.3 Solution: Undo / Compensation Action Rollback Stack
 */

export interface CompensationAction {
  actionName: string;
  compensate: () => string;
}

export class CompensationStack {
  private stack: CompensationAction[] = [];
  public rollbackLog: string[] = [];

  push(actionName: string, compensate: () => string): void {
    this.stack.push({ actionName, compensate });
  }

  get depth(): number {
    return this.stack.length;
  }

  rollback(): { rolledBackCount: number; messages: string[] } {
    const messages: string[] = [];
    const count = this.stack.length;

    // Unwind LIFO
    while (this.stack.length > 0) {
      const item = this.stack.pop();
      if (!item) break;
      const msg = item.compensate();
      messages.push(`Compensated [${item.actionName}]: ${msg}`);
      this.rollbackLog.push(msg);
    }

    return { rolledBackCount: count, messages };
  }
}
