/**
 * Lab 27: Dataset Curator and Evaluator
 * Solution implementation for conversational dataset curation, schema validation,
 * deterministic train/val splitting, and knowledge distillation loss evaluation.
 */

export interface Message {
  role: "system" | "user" | "assistant" | string;
  content: string;
}

export interface ConversationSample {
  id?: string;
  messages: Message[];
}

export interface SplitResult {
  train: ConversationSample[];
  val: ConversationSample[];
}

export interface DistillationLossResult {
  ceLoss: number;
  kl: number;
  scaledKl: number;
  totalLoss: number;
}

export class DatasetCurator {
  /**
   * Converts an array of message turns into a ChatML string.
   * Format: <|im_start|>role\ncontent<|im_end|>
   */
  toChatML(messages: Message[]): string {
    // Blank turns are dropped, but a kept turn's content is not trimmed: in
    // training data the whitespace is part of the target.
    return messages
      .filter((m) => m.content && m.content.trim().length > 0)
      .map((m) => `<|im_start|>${m.role}\n${m.content}<|im_end|>`)
      .join("\n");
  }

  /**
   * Checkpoint 1: Ingests raw conversation pairs, strips empty messages and duplicates,
   * and converts to ChatML string format.
   */
  ingestAndCurate(rawSamples: ConversationSample[]): {
    cleaned: ConversationSample[];
    chatml: string[];
    removedCount: number;
  } {
    const cleaned: ConversationSample[] = [];
    const chatmlList: string[] = [];
    const seenSignatures = new Set<string>();
    let removedCount = 0;

    for (const sample of rawSamples) {
      // Strip empty message turns
      const filteredMessages = (sample.messages || []).filter(
        (m) =>
          m && typeof m.content === "string" && m.content.trim().length > 0,
      );

      if (filteredMessages.length === 0) {
        removedCount++;
        continue;
      }

      const chatml = this.toChatML(filteredMessages);

      // Check duplicate
      if (seenSignatures.has(chatml)) {
        removedCount++;
        continue;
      }

      seenSignatures.add(chatml);
      const cleanedSample: ConversationSample = {
        id: sample.id,
        messages: filteredMessages,
      };
      cleaned.push(cleanedSample);
      chatmlList.push(chatml);
    }

    return { cleaned, chatml: chatmlList, removedCount };
  }

  /**
   * Checkpoint 2: Validates schema, enforcing presence of user and assistant turns.
   */
  validateSchema(sample: ConversationSample): boolean {
    if (
      !sample ||
      !Array.isArray(sample.messages) ||
      sample.messages.length < 2
    ) {
      return false;
    }

    let hasUser = false;
    let hasAssistant = false;

    for (const m of sample.messages) {
      if (
        !m ||
        typeof m.content !== "string" ||
        m.content.trim().length === 0
      ) {
        return false;
      }
      if (m.role === "user") {
        hasUser = true;
      } else if (m.role === "assistant") {
        hasAssistant = true;
      }
    }

    return hasUser && hasAssistant;
  }

  /**
   * Checkpoint 2: Performs deterministic train/validation split (80/20 default).
   */
  splitTrainVal(
    samples: ConversationSample[],
    trainRatio = 0.8,
    seed = 42,
  ): SplitResult {
    if (!samples || samples.length === 0) {
      return { train: [], val: [] };
    }

    // Deterministic shuffle using 32-bit LCG
    const shuffled = [...samples];
    let state = seed >>> 0;
    for (let i = shuffled.length - 1; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = state % (i + 1);
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }

    const trainCount = Math.floor(shuffled.length * trainRatio);
    return {
      train: shuffled.slice(0, trainCount),
      val: shuffled.slice(trainCount),
    };
  }

  /**
   * Softmax computation with numerical stability and temperature scaling.
   */
  private softmax(logits: number[], temperature = 1.0): number[] {
    const scaled = logits.map((l) => l / temperature);
    const maxVal = Math.max(...scaled);
    const exps = scaled.map((l) => Math.exp(l - maxVal));
    const sum = exps.reduce((acc, v) => acc + v, 0);
    return exps.map((e) => e / sum);
  }

  /**
   * Checkpoint 3: Evaluates distillation loss combining Cross-Entropy and KL-divergence
   * given teacher and student logits with temperature T and weight alpha.
   * Total Loss = (1 - alpha) * L_CE + alpha * T^2 * L_KD
   */
  evaluateDistillationLoss(
    studentLogits: number[],
    teacherLogits: number[],
    targetLabel: number,
    temperature = 2.0,
    alpha = 0.5,
  ): DistillationLossResult {
    if (studentLogits.length !== teacherLogits.length) {
      throw new Error("Student and teacher logits must have equal length");
    }
    if (targetLabel < 0 || targetLabel >= studentLogits.length) {
      throw new Error(`Target label ${targetLabel} is out of bounds`);
    }

    // 1. Hard Cross-Entropy Loss on ground-truth label (T = 1.0)
    const studentProbsBase = this.softmax(studentLogits, 1.0);
    const probTarget = Math.max(studentProbsBase[targetLabel], 1e-12);
    const ceLoss = -Math.log(probTarget);

    // 2. Soft distributions at temperature T
    const teacherProbs = this.softmax(teacherLogits, temperature);
    const studentProbs = this.softmax(studentLogits, temperature);

    // 3. KL Divergence: sum p_k * log(p_k / q_k)
    let kl = 0;
    for (let i = 0; i < teacherProbs.length; i++) {
      const p = Math.max(teacherProbs[i], 1e-12);
      const q = Math.max(studentProbs[i], 1e-12);
      kl += p * Math.log(p / q);
    }

    // 4. Combined weighted loss
    // alpha weights the teacher's soft-target KL term
    const scaledKl = temperature ** 2 * kl;
    const totalLoss = (1.0 - alpha) * ceLoss + alpha * scaledKl;

    return {
      ceLoss,
      kl,
      scaledKl,
      totalLoss,
    };
  }
}

/** Numerically stable softmax with temperature scaling (shared by the teacher/student loop). */
export function softmax(logits: number[], temperature = 1.0): number[] {
  const scaled = logits.map((z) => z / temperature);
  const maxVal = Math.max(...scaled);
  const exps = scaled.map((z) => Math.exp(z - maxVal));
  const sum = exps.reduce((acc, v) => acc + v, 0);
  return exps.map((e) => e / Math.max(sum, 1e-12));
}

export interface TeacherSpec {
  vocabSize: number;
  hiddenDim: number;
  seed: number;
}

/**
 * A deterministic teacher: its logits are a pinned, reproducible function of the
 * prompt tokens and a seed. This is a recorded teacher fixture injected at the
 * distillation seam — no network, hosted model, paid call or model download.
 */
export class DeterministicTeacher {
  readonly spec: TeacherSpec;

  constructor(spec: TeacherSpec) {
    this.spec = spec;
  }

  /** Pinned teacher weights, analogous to a frozen checkpoint at a fixed revision. */
  logits(promptTokens: number[], vocabSize = this.spec.vocabSize): number[] {
    const { hiddenDim, seed } = this.spec;
    const features = new Array<number>(hiddenDim).fill(0);
    if (promptTokens.length > 0) {
      for (const t of promptTokens) {
        const idx = ((t % hiddenDim) + hiddenDim) % hiddenDim;
        features[idx] = (features[idx] ?? 0) + 1 / promptTokens.length;
      }
    }
    const out: number[] = [];
    for (let v = 0; v < vocabSize; v++) {
      let z = 0;
      for (let h = 0; h < hiddenDim; h++) {
        z +=
          Math.sin((v + 1) * 3 + (h + 1) * 5 + seed) * 0.5 * (features[h] ?? 0);
      }
      out.push(z);
    }
    return out;
  }
}

export interface DistillationRun {
  lossHistory: number[];
  finalLoss: number;
  converged: boolean;
}

/**
 * A genuine distillation loop: a student linear model is initialised from pinned
 * weights, and each step computes the real CE + temperature-scaled KL loss at the
 * teacher seam then applies the analytic gradient. The loss history is measured,
 * never authored.
 */
export function runDistillationLoop(
  samples: Array<{ input: number[]; target: number }>,
  teacher: DeterministicTeacher,
  steps = 12,
  learningRate = 0.5,
  temperature = 2.0,
  alpha = 0.5,
): DistillationRun {
  const vocabSize = teacher.spec.vocabSize;
  const hiddenDim = teacher.spec.hiddenDim;
  const curator = new DatasetCurator();
  const weights: number[][] = Array.from({ length: vocabSize }, (_, v) =>
    Array.from(
      { length: hiddenDim },
      (_, h) => Math.sin((v + 1) * 13 + (h + 1) * 7 + teacher.spec.seed) * 0.1,
    ),
  );
  const biases = new Array<number>(vocabSize).fill(0);

  const forward = (features: number[]): number[] =>
    Array.from({ length: vocabSize }, (_, v) => {
      let z = biases[v] ?? 0;
      for (let h = 0; h < hiddenDim; h++) {
        z += (weights[v]?.[h] ?? 0) * (features[h] ?? 0);
      }
      return z;
    });

  const lossHistory: number[] = [];
  for (let step = 0; step < steps; step++) {
    let total = 0;
    const gradW: number[][] = Array.from({ length: vocabSize }, () =>
      new Array<number>(hiddenDim).fill(0),
    );
    const gradB = new Array<number>(vocabSize).fill(0);

    for (const sample of samples) {
      const features = new Array<number>(hiddenDim).fill(0);
      if (sample.input.length > 0) {
        for (const t of sample.input) {
          const idx = ((t % hiddenDim) + hiddenDim) % hiddenDim;
          features[idx] = (features[idx] ?? 0) + 1 / sample.input.length;
        }
      }
      const studentLogits = forward(features);
      const teacherLogits = teacher.logits(sample.input, vocabSize);
      const loss = curator.evaluateDistillationLoss(
        studentLogits,
        teacherLogits,
        sample.target,
        temperature,
        alpha,
      );
      total += loss.totalLoss;

      const pStudent = softmax(studentLogits, 1.0);
      const qStudent = softmax(studentLogits, temperature);
      const qTeacher = softmax(teacherLogits, temperature);
      const targetIdx = ((sample.target % vocabSize) + vocabSize) % vocabSize;
      for (let v = 0; v < vocabSize; v++) {
        const y = v === targetIdx ? 1 : 0;
        const dz =
          (1 - alpha) * ((pStudent[v] ?? 0) - y) +
          alpha * temperature * ((qStudent[v] ?? 0) - (qTeacher[v] ?? 0));
        for (let h = 0; h < hiddenDim; h++) {
          gradW[v][h] = (gradW[v][h] ?? 0) + dz * (features[h] ?? 0);
        }
        gradB[v] = (gradB[v] ?? 0) + dz;
      }
    }

    const avgLoss = total / samples.length;
    lossHistory.push(Number(avgLoss.toFixed(6)));
    for (let v = 0; v < vocabSize; v++) {
      for (let h = 0; h < hiddenDim; h++) {
        weights[v][h] =
          (weights[v][h] ?? 0) -
          (learningRate * (gradW[v][h] ?? 0)) / samples.length;
      }
      biases[v] =
        (biases[v] ?? 0) - (learningRate * (gradB[v] ?? 0)) / samples.length;
    }
  }

  const finalLoss = lossHistory[lossHistory.length - 1] ?? 0;
  return {
    lossHistory,
    finalLoss,
    converged: finalLoss < (lossHistory[0] ?? 0),
  };
}
