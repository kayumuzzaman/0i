/**
 * Project G Solution: Distil and Serve Service.
 *
 * Implements:
 * 1. Knowledge distillation trainer: Task cross-entropy + scaled teacher-student KL divergence.
 * 2. Inference serving engine: Paged KV-cache block allocation and continuous batch scheduler.
 * 3. Performance benchmarking: Tracks TTFT, TPOT, and throughput (tokens/sec).
 */

export interface DistillationLossResult {
  loss: number;
  taskLoss: number;
  klLoss: number;
  scaledKlLoss: number;
}

export interface TrainingSample {
  input: number[] | string;
  target: number;
  teacherLogits: number[];
}

export interface TrainResult {
  initialLoss: number;
  finalLoss: number;
  lossHistory: number[];
  steps: number;
  converged: boolean;
}

export interface InferenceRequest {
  id: string;
  prompt: string | number[];
  maxTokens: number;
  arrivalTime?: number;
}

export interface InferenceResult {
  id: string;
  prompt: string | number[];
  tokens: number[];
  text: string;
  tokensGenerated: number;
  blocksUsed: number;
  ttftMs: number;
  tpotMs: number;
  totalLatencyMs: number;
}

export interface BenchmarkResult {
  completedRequests: number;
  totalTokens: number;
  elapsedSeconds: number;
  throughputTokensPerSec: number;
  meanTtftMs: number;
  meanTpotMs: number;
  requests: InferenceResult[];
}

export interface ExecutionHistoryStep {
  step: number;
  runningCount: number;
  allocatedBlocks: number;
  activeIds: string[];
}

export interface DistilAndServeConfig {
  totalBlocks?: number;
  blockSize?: number;
  vocabSize?: number;
  hiddenDim?: number;
  temperature?: number;
  alpha?: number;
  learningRate?: number;
}

interface ActiveRequest {
  id: string;
  prompt: string | number[];
  promptTokens: number[];
  generatedTokens: number[];
  maxTokens: number;
  arrivalTime: number;
  firstTokenTime: number | null;
  decodeSteps: number;
}

export function encodePrompt(
  prompt: string | number[],
  vocabSize: number,
): number[] {
  if (Array.isArray(prompt)) {
    return prompt.map(
      (t) => ((Math.floor(t) % vocabSize) + vocabSize) % vocabSize,
    );
  }
  if (!prompt || typeof prompt !== "string") return [0];
  const words = prompt.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [0];
  return words.map((w, i) => {
    let hash = 0;
    for (let c = 0; c < w.length; c++) {
      hash = (hash * 31 + w.charCodeAt(c)) >>> 0;
    }
    return ((hash >>> 0) + i) % vocabSize;
  });
}

export function decodeTokens(tokens: number[]): string {
  return tokens.map((t) => `tok_${t}`).join(" ");
}

export function tokensToFeature(tokens: number[], hiddenDim: number): number[] {
  const feat = new Array<number>(hiddenDim).fill(0);
  if (tokens.length === 0) return feat;
  for (let i = 0; i < tokens.length; i++) {
    const dimIdx = (tokens[i] ?? 0) % hiddenDim;
    feat[dimIdx] = (feat[dimIdx] ?? 0) + 1.0 / tokens.length;
  }
  return feat;
}

export function softmax(logits: number[], temperature = 1.0): number[] {
  const scaled = logits.map((z) => z / temperature);
  const maxVal = Math.max(...scaled);
  const exps = scaled.map((z) => Math.exp(z - maxVal));
  const sumExp = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / Math.max(sumExp, 1e-12));
}

export function computeDistillationLoss(
  studentLogits: number[],
  teacherLogits: number[],
  target: number,
  temperature = 2.0,
  alpha = 0.5,
): DistillationLossResult {
  const vocabSize = studentLogits.length;
  // 1. Task cross-entropy loss (at T = 1.0)
  const studentProbs = softmax(studentLogits, 1.0);
  const targetIdx = ((target % vocabSize) + vocabSize) % vocabSize;
  const targetProb = Math.max(studentProbs[targetIdx] ?? 1e-12, 1e-12);
  const taskLoss = -Math.log(targetProb);

  // 2. Soft probabilities at temperature T
  const softStudentProbs = softmax(studentLogits, temperature);
  const softTeacherProbs = softmax(teacherLogits, temperature);

  // 3. KL Divergence: sum(q_t * (ln(q_t) - ln(q_s)))
  let klLoss = 0.0;
  for (let i = 0; i < vocabSize; i++) {
    const qt = Math.max(softTeacherProbs[i] ?? 1e-12, 1e-12);
    const qs = Math.max(softStudentProbs[i] ?? 1e-12, 1e-12);
    klLoss += qt * Math.log(qt / qs);
  }
  klLoss = Math.max(0.0, klLoss);

  // 4. Combined loss with Hinton's T^2 scaling
  const scaledKlLoss = temperature * temperature * klLoss;
  const totalLoss = (1.0 - alpha) * taskLoss + alpha * scaledKlLoss;

  return {
    loss: Number(totalLoss.toFixed(6)),
    taskLoss: Number(taskLoss.toFixed(6)),
    klLoss: Number(klLoss.toFixed(6)),
    scaledKlLoss: Number(scaledKlLoss.toFixed(6)),
  };
}

export class BlockManager {
  readonly totalBlocks: number;
  readonly blockSize: number;
  private freeBlockIds: number[];
  private requestAllocations: Map<string, number[]>;

  constructor(totalBlocks = 16, blockSize = 4) {
    this.totalBlocks = totalBlocks;
    this.blockSize = blockSize;
    this.freeBlockIds = Array.from({ length: totalBlocks }, (_, i) => i);
    this.requestAllocations = new Map();
  }

  get allocatedBlocksCount(): number {
    return this.totalBlocks - this.freeBlockIds.length;
  }

  get freeBlocksCount(): number {
    return this.freeBlockIds.length;
  }

  canAllocate(numTokens: number): boolean {
    const blocksNeeded = Math.ceil(Math.max(1, numTokens) / this.blockSize);
    return this.freeBlockIds.length >= blocksNeeded;
  }

  allocateForRequest(requestId: string, numTokens: number): number[] {
    const blocksNeeded = Math.ceil(Math.max(1, numTokens) / this.blockSize);
    if (this.freeBlockIds.length < blocksNeeded) {
      throw new Error(
        `Insufficient KV blocks: requested ${blocksNeeded}, free ${this.freeBlockIds.length}`,
      );
    }
    const allocated: number[] = [];
    for (let i = 0; i < blocksNeeded; i++) {
      const b = this.freeBlockIds.shift();
      if (b !== undefined) allocated.push(b);
    }
    this.requestAllocations.set(requestId, allocated);
    return allocated;
  }

  appendToken(requestId: string, currentTokenCount: number): boolean {
    const currentBlocks = this.requestAllocations.get(requestId) ?? [];
    const capacity = currentBlocks.length * this.blockSize;
    if (currentTokenCount > capacity) {
      if (this.freeBlockIds.length === 0) {
        return false;
      }
      const newBlock = this.freeBlockIds.shift();
      if (newBlock !== undefined) {
        currentBlocks.push(newBlock);
        this.requestAllocations.set(requestId, currentBlocks);
      }
    }
    return true;
  }

  freeRequest(requestId: string): number[] {
    const blocks = this.requestAllocations.get(requestId) ?? [];
    for (const b of blocks) {
      this.freeBlockIds.push(b);
    }
    this.requestAllocations.delete(requestId);
    return blocks;
  }

  getRequestBlocks(requestId: string): number[] {
    return this.requestAllocations.get(requestId) ?? [];
  }
}

export class DistilAndServeService {
  readonly blockManager: BlockManager;
  readonly vocabSize: number;
  readonly hiddenDim: number;
  private studentWeights: number[][]; // [vocabSize][hiddenDim]
  private studentBiases: number[]; // [vocabSize]

  private waitingQueue: InferenceRequest[] = [];
  private runningQueue: ActiveRequest[] = [];
  readonly completedRequests: InferenceResult[] = [];
  readonly executionHistory: ExecutionHistoryStep[] = [];
  private stepCount = 0;

  constructor(config: DistilAndServeConfig = {}) {
    this.vocabSize = config.vocabSize ?? 16;
    this.hiddenDim = config.hiddenDim ?? 8;
    this.blockManager = new BlockManager(
      config.totalBlocks ?? 16,
      config.blockSize ?? 4,
    );

    // Initialize student model weights deterministically
    this.studentWeights = Array.from({ length: this.vocabSize }, (_, v) =>
      Array.from(
        { length: this.hiddenDim },
        (_, h) => Math.sin(v * 13 + h * 7) * 0.1,
      ),
    );
    this.studentBiases = Array.from({ length: this.vocabSize }, () => 0.0);
  }

  computeDistillationLoss(
    studentLogits: number[],
    teacherLogits: number[],
    target: number,
    temperature = 2.0,
    alpha = 0.5,
  ): DistillationLossResult {
    return computeDistillationLoss(
      studentLogits,
      teacherLogits,
      target,
      temperature,
      alpha,
    );
  }

  private forwardStudent(features: number[]): number[] {
    const logits: number[] = new Array<number>(this.vocabSize).fill(0);
    for (let v = 0; v < this.vocabSize; v++) {
      let sum = this.studentBiases[v] ?? 0;
      const row = this.studentWeights[v] ?? [];
      for (let h = 0; h < this.hiddenDim; h++) {
        sum += (row[h] ?? 0) * (features[h] ?? 0);
      }
      logits[v] = sum;
    }
    return logits;
  }

  trainStudent(
    trainingData: TrainingSample[],
    steps = 30,
    learningRate = 0.5,
    temperature = 2.0,
    alpha = 0.5,
  ): TrainResult {
    if (trainingData.length === 0) {
      return {
        initialLoss: 0,
        finalLoss: 0,
        lossHistory: [],
        steps: 0,
        converged: false,
      };
    }

    const lossHistory: number[] = [];
    const numSamples = trainingData.length;

    for (let step = 0; step < steps; step++) {
      let stepTotalLoss = 0.0;
      const gradW: number[][] = Array.from({ length: this.vocabSize }, () =>
        new Array<number>(this.hiddenDim).fill(0),
      );
      const gradB: number[] = new Array<number>(this.vocabSize).fill(0);

      for (const sample of trainingData) {
        const tokens =
          typeof sample.input === "string"
            ? encodePrompt(sample.input, this.vocabSize)
            : sample.input;
        const x = tokensToFeature(tokens, this.hiddenDim);
        const zStudent = this.forwardStudent(x);
        const zTeacher = sample.teacherLogits;

        const lossResult = computeDistillationLoss(
          zStudent,
          zTeacher,
          sample.target,
          temperature,
          alpha,
        );
        stepTotalLoss += lossResult.loss;

        // Soft probabilities for analytic gradients
        const pStudent = softmax(zStudent, 1.0);
        const qStudent = softmax(zStudent, temperature);
        const qTeacher = softmax(zTeacher, temperature);

        const targetIdx =
          ((sample.target % this.vocabSize) + this.vocabSize) % this.vocabSize;

        // Gradient wrt student logits:
        // dL/dz_s = (1 - alpha) * (p_s - y) + alpha * T * (q_s - q_t)
        for (let v = 0; v < this.vocabSize; v++) {
          const y = v === targetIdx ? 1.0 : 0.0;
          const ceGrad = (pStudent[v] ?? 0) - y;
          const klGrad =
            temperature * ((qStudent[v] ?? 0) - (qTeacher[v] ?? 0));
          const dz = (1.0 - alpha) * ceGrad + alpha * klGrad;

          const rowGrad = gradW[v];
          if (rowGrad) {
            for (let h = 0; h < this.hiddenDim; h++) {
              rowGrad[h] = (rowGrad[h] ?? 0) + dz * (x[h] ?? 0);
            }
          }
          gradB[v] = (gradB[v] ?? 0) + dz;
        }
      }

      // Update student weights via gradient descent
      const avgLoss = stepTotalLoss / numSamples;
      lossHistory.push(Number(avgLoss.toFixed(6)));

      for (let v = 0; v < this.vocabSize; v++) {
        const row = this.studentWeights[v];
        const rowGrad = gradW[v];
        if (row && rowGrad) {
          for (let h = 0; h < this.hiddenDim; h++) {
            row[h] =
              (row[h] ?? 0) - (learningRate * (rowGrad[h] ?? 0)) / numSamples;
          }
        }
        this.studentBiases[v] =
          (this.studentBiases[v] ?? 0) -
          (learningRate * (gradB[v] ?? 0)) / numSamples;
      }
    }

    const initialLoss = lossHistory[0] ?? 0;
    const finalLoss = lossHistory[lossHistory.length - 1] ?? 0;
    const converged = finalLoss < initialLoss * 0.7;

    return {
      initialLoss,
      finalLoss,
      lossHistory,
      steps,
      converged,
    };
  }

  private predictNextToken(sequence: number[]): number {
    const feat = tokensToFeature(sequence, this.hiddenDim);
    const logits = this.forwardStudent(feat);
    let bestToken = 0;
    let maxLogit = -Infinity;
    for (let v = 0; v < this.vocabSize; v++) {
      const val = logits[v] ?? -Infinity;
      if (val > maxLogit) {
        maxLogit = val;
        bestToken = v;
      }
    }
    return bestToken;
  }

  addRequest(request: InferenceRequest): void {
    const totalTokens =
      encodePrompt(request.prompt, this.vocabSize).length + request.maxTokens;
    const pool = this.blockManager.totalBlocks;
    // A request larger than the whole pool would wait for ever.
    if (totalTokens > pool * this.blockManager.blockSize) {
      throw new Error(
        `${request.id} needs ${totalTokens} tokens of the ${pool} blocks`,
      );
    }
    this.waitingQueue.push({
      ...request,
      arrivalTime: request.arrivalTime ?? performance.now(),
    });
  }

  step(): boolean {
    const now = performance.now();

    // 1. Admission: schedule waiting requests into free blocks
    while (this.waitingQueue.length > 0) {
      const nextReq = this.waitingQueue[0];
      if (!nextReq) break;
      const promptTokens = encodePrompt(nextReq.prompt, this.vocabSize);
      if (this.blockManager.canAllocate(promptTokens.length)) {
        this.waitingQueue.shift();
        this.blockManager.allocateForRequest(nextReq.id, promptTokens.length);
        const active: ActiveRequest = {
          id: nextReq.id,
          prompt: nextReq.prompt,
          promptTokens,
          generatedTokens: [],
          maxTokens: nextReq.maxTokens,
          arrivalTime: nextReq.arrivalTime ?? now,
          firstTokenTime: null,
          decodeSteps: 0,
        };
        this.runningQueue.push(active);
      } else {
        break; // Await block release from completed requests
      }
    }

    if (this.runningQueue.length === 0) {
      return this.waitingQueue.length > 0;
    }

    // Record execution state for concurrency inspection
    this.executionHistory.push({
      step: this.stepCount,
      runningCount: this.runningQueue.length,
      allocatedBlocks: this.blockManager.allocatedBlocksCount,
      activeIds: this.runningQueue.map((r) => r.id),
    });

    const stillRunning: ActiveRequest[] = [];

    // 2. Decode iteration across all admitted requests, the oldest first
    const pending = [...this.runningQueue];
    for (let req = pending.shift(); req; req = pending.shift()) {
      // Check if current token length requires an additional block
      const totalTokens =
        req.promptTokens.length + req.generatedTokens.length + 1;
      let blockOk = this.blockManager.appendToken(req.id, totalTokens);
      while (!blockOk) {
        // Evict the youngest request, so the oldest always moves on. When this one
        // is the youngest, it goes back to the queue itself.
        const victim: ActiveRequest = pending.pop() ?? req;
        this.blockManager.freeRequest(victim.id);
        this.waitingQueue.unshift({
          id: victim.id,
          prompt: victim.prompt,
          maxTokens: victim.maxTokens,
          arrivalTime: victim.arrivalTime,
        });
        if (victim === req) break;
        blockOk = this.blockManager.appendToken(req.id, totalTokens);
      }
      if (!blockOk) continue;

      // Autoregressive student token generation
      const seq = [...req.promptTokens, ...req.generatedTokens];
      const nextToken = this.predictNextToken(seq);
      req.generatedTokens.push(nextToken);
      // Read the clock after the first token exists: TTFT is the wait plus its computation.
      req.firstTokenTime ??= performance.now();
      req.decodeSteps++;

      // Check for completion
      if (req.generatedTokens.length >= req.maxTokens) {
        const blocksUsed = this.blockManager.getRequestBlocks(req.id).length;
        this.blockManager.freeRequest(req.id);

        const completionTime = performance.now();
        const ttftMs = Math.max(0.1, req.firstTokenTime - req.arrivalTime);
        const totalLatencyMs = Math.max(
          ttftMs,
          completionTime - req.arrivalTime,
        );
        const decodeTimeMs = Math.max(0.01, totalLatencyMs - ttftMs);
        const tpotMs =
          req.generatedTokens.length > 1
            ? decodeTimeMs / (req.generatedTokens.length - 1)
            : decodeTimeMs;

        this.completedRequests.push({
          id: req.id,
          prompt: req.prompt,
          tokens: req.generatedTokens,
          text: decodeTokens(req.generatedTokens),
          tokensGenerated: req.generatedTokens.length,
          blocksUsed,
          ttftMs: Number(ttftMs.toFixed(3)),
          tpotMs: Number(tpotMs.toFixed(3)),
          totalLatencyMs: Number(totalLatencyMs.toFixed(3)),
        });
      } else {
        stillRunning.push(req);
      }
    }

    this.runningQueue = stillRunning;
    this.stepCount++;
    return this.runningQueue.length > 0 || this.waitingQueue.length > 0;
  }

  processAll(): InferenceResult[] {
    // The oldest request moves on in every step, so the loop ends.
    while (this.step()) {
      // iterate until empty
    }
    return this.completedRequests;
  }

  serveRequest(prompt: string | number[], maxTokens = 8): InferenceResult {
    const reqId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    this.addRequest({ id: reqId, prompt, maxTokens });
    this.processAll();
    const result = this.completedRequests.find((r) => r.id === reqId);
    if (!result) {
      throw new Error(`Failed to serve request ${reqId}`);
    }
    return result;
  }

  benchmark(requests: InferenceRequest[]): BenchmarkResult {
    const startTime = performance.now();
    for (const req of requests) {
      this.addRequest(req);
    }
    this.processAll();
    const elapsedSeconds = Math.max(
      0.001,
      (performance.now() - startTime) / 1000,
    );
    const totalTokens = this.completedRequests.reduce(
      (sum, r) => sum + r.tokensGenerated,
      0,
    );
    const throughputTokensPerSec = Number(
      (totalTokens / elapsedSeconds).toFixed(2),
    );
    const meanTtftMs = Number(
      (
        this.completedRequests.reduce((sum, r) => sum + r.ttftMs, 0) /
        Math.max(1, this.completedRequests.length)
      ).toFixed(3),
    );
    const meanTpotMs = Number(
      (
        this.completedRequests.reduce((sum, r) => sum + r.tpotMs, 0) /
        Math.max(1, this.completedRequests.length)
      ).toFixed(3),
    );

    return {
      completedRequests: this.completedRequests.length,
      totalTokens,
      elapsedSeconds: Number(elapsedSeconds.toFixed(4)),
      throughputTokensPerSec,
      meanTtftMs,
      meanTpotMs,
      requests: [...this.completedRequests],
    };
  }

  /** Deterministic fingerprint of the pinned student artifact (FNV-1a, 64-bit). */
  artifactHash(): string {
    return artifactHash(this.studentWeights, this.studentBiases);
  }
}

/**
 * A recorded provider seam: teacher responses are pinned at a revision and
 * injected by request key. There is no network fallback — an unrecorded request
 * fails loudly, which is what makes the fixture boundary honest.
 */
export interface RecordedResponse {
  request: string;
  logits: number[];
}

export class RecordedTeacherProvider {
  readonly revision: string;
  private responses: Map<string, number[]>;

  constructor(revision: string, responses: RecordedResponse[]) {
    this.revision = revision;
    this.responses = new Map(responses.map((r) => [r.request, [...r.logits]]));
  }

  complete(promptTokens: number[]): number[] {
    const key = promptTokens.join(",");
    const hit = this.responses.get(key);
    if (!hit) {
      throw new Error(
        `No recorded teacher response for [${key}] at revision ${this.revision}`,
      );
    }
    return [...hit];
  }
}

export interface RunRecord {
  runId: string;
  config: Record<string, unknown>;
  initialLoss: number;
  finalLoss: number;
  artifactHash: string;
  recordedAt: number;
}

/** An in-memory, MLflow-shaped experiment tracker for recorded training runs. */
export class ExperimentTracker {
  private runs: RunRecord[] = [];

  logRun(
    config: Record<string, unknown>,
    result: TrainResult,
    artifactHashValue: string,
  ): RunRecord {
    const record: RunRecord = {
      runId: `run_${this.runs.length + 1}`,
      config: { ...config },
      initialLoss: result.initialLoss,
      finalLoss: result.finalLoss,
      artifactHash: artifactHashValue,
      recordedAt: 0,
    };
    this.runs.push(record);
    return record;
  }

  getRuns(): RunRecord[] {
    return [...this.runs];
  }

  getRun(runId: string): RunRecord | undefined {
    return this.runs.find((r) => r.runId === runId);
  }
}

/** Deterministic fingerprint of the pinned student artifact (FNV-1a, 64-bit). */
export function artifactHash(weights: number[][], biases: number[]): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const add = (n: number) => {
    const bits = BigInt(Math.round(n * 10000));
    hash ^= bits & 0xffffffffn;
    hash = (hash * prime) & 0xffffffffffffffffn;
  };
  for (const row of weights) for (const w of row) add(w);
  for (const b of biases) add(b);
  return hash.toString(16).padStart(16, "0");
}

export interface TrainedRun {
  train: TrainResult;
  run: RunRecord;
}

/** Extends the real training loop with the recorded seam and experiment tracking. */
export function trainWithTracking(
  service: DistilAndServeService,
  inputs: number[][],
  targets: number[],
  provider: RecordedTeacherProvider,
  tracker: ExperimentTracker,
  steps = 30,
  learningRate = 0.5,
  temperature = 2.0,
  alpha = 0.5,
): TrainedRun {
  const trainingData = inputs.map((input, i) => ({
    input,
    target: targets[i] ?? 0,
    teacherLogits: provider.complete(input),
  }));
  const train = service.trainStudent(
    trainingData,
    steps,
    learningRate,
    temperature,
    alpha,
  );
  const hash = service.artifactHash();
  const run = tracker.logRun(
    {
      teacherRevision: provider.revision,
      steps,
      learningRate,
      temperature,
      alpha,
      samples: inputs.length,
    },
    train,
    hash,
  );
  return { train, run };
}
