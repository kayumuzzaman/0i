// Supporting definitions for the teaching excerpt (not shown in the book).
export type DistillationLossResult = {
  loss: number;
  taskLoss: number;
  klLoss: number;
  scaledKlLoss: number;
};
type Req = { id: string; prompt: string | number[]; maxTokens: number };
type RunningReq = Req & {
  promptTokens: number[];
  generatedTokens: number[];
};

class BlockManager {
  canAllocate(_tokens: number): boolean {
    return true;
  }
  allocateForRequest(_id: string, _tokens: number): void {}
  appendToken(_id: string, _tokens: number): void {}
  freeRequest(_id: string): void {}
}

function softmax(xs: number[], temperature: number): number[] {
  const scaled = xs.map((x) => x / temperature);
  const max = Math.max(...scaled);
  const exps = scaled.map((x) => Math.exp(x - max));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((x) => x / total);
}

function encodePrompt(prompt: string | number[], _vocabSize: number): number[] {
  return typeof prompt === "string"
    ? [...prompt].map((c) => c.charCodeAt(0))
    : prompt;
}

class ServiceSupport {
  waitingQueue: Req[] = [];
  runningQueue: RunningReq[] = [];
  completedRequests: unknown[] = [];
  vocabSize = 100;

  predictNextToken(_tokens: number[]): number {
    return 0;
  }
  formatCompleted(req: RunningReq): unknown {
    return req;
  }
}

// #region service
// code/ts/snippets/proj-g/service.ts
export class DistilAndServeService extends ServiceSupport {
  readonly blockManager: BlockManager = new BlockManager();

  computeDistillationLoss(
    studentLogits: number[],
    teacherLogits: number[],
    target: number,
    temperature = 2.0,
    alpha = 0.5,
  ): DistillationLossResult {
    const studentProbs = softmax(studentLogits, 1.0);
    const taskLoss = -Math.log(Math.max(studentProbs[target], 1e-12));

    const softStudent = softmax(studentLogits, temperature);
    const softTeacher = softmax(teacherLogits, temperature);
    let klLoss = 0.0;
    for (let i = 0; i < studentLogits.length; i++) {
      klLoss += softTeacher[i] * Math.log(softTeacher[i] / softStudent[i]);
    }
    const scaledKlLoss = temperature * temperature * klLoss;
    const loss = (1.0 - alpha) * taskLoss + alpha * scaledKlLoss;
    return { loss, taskLoss, klLoss, scaledKlLoss };
  }

  step(): boolean {
    // 1. Admission: check waiting queue & block capacity
    while (this.waitingQueue.length > 0) {
      const nextReq = this.waitingQueue[0];
      const promptTokens = encodePrompt(nextReq.prompt, this.vocabSize);
      if (this.blockManager.canAllocate(promptTokens.length)) {
        this.waitingQueue.shift();
        this.blockManager.allocateForRequest(nextReq.id, promptTokens.length);
        this.runningQueue.push({
          ...nextReq,
          promptTokens,
          generatedTokens: [],
        });
      } else {
        break; // Await block release from active requests
      }
    }
    // 2. Decode iteration across all admitted requests
    for (const req of this.runningQueue) {
      // The full solution preempts a request here when no block is free.
      this.blockManager.appendToken(
        req.id,
        req.promptTokens.length + req.generatedTokens.length + 1,
      );
      req.generatedTokens.push(
        this.predictNextToken([...req.promptTokens, ...req.generatedTokens]),
      );
      if (req.generatedTokens.length >= req.maxTokens) {
        this.blockManager.freeRequest(req.id);
        this.completedRequests.push(this.formatCompleted(req));
      }
    }
    // 3. Finished requests leave the batch, so their places are free in the next step
    this.runningQueue = this.runningQueue.filter(
      (req) => req.generatedTokens.length < req.maxTokens,
    );
    return this.runningQueue.length > 0 || this.waitingQueue.length > 0;
  }
}
// #endregion service
