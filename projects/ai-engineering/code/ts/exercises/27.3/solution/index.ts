/**
 * Exercise 27.3: KL Divergence Loss for Distillation
 * Computes softened softmax distributions, KL divergence scaled by T^2, and total distillation loss.
 */

export interface DistillationLossResult {
  ceLoss: number;
  kdLoss: number;
  totalLoss: number;
  studentProbs: number[];
  teacherProbs: number[];
}

function softmax(logits: number[], temperature: number): number[] {
  const scaled = logits.map((l) => l / temperature);
  const maxL = Math.max(...scaled);
  const exps = scaled.map((l) => Math.exp(l - maxL));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

export function computeDistillationLoss(
  studentLogits: number[],
  teacherLogits: number[],
  targetIndex: number,
  temperature: number = 2.0,
  alpha: number = 0.5,
): DistillationLossResult {
  if (
    studentLogits.length !== teacherLogits.length ||
    studentLogits.length === 0
  ) {
    throw new Error(
      "Student and teacher logits must have matching non-zero lengths",
    );
  }
  if (targetIndex < 0 || targetIndex >= studentLogits.length) {
    throw new Error("targetIndex is out of bounds");
  }
  if (temperature <= 0) {
    throw new Error("Temperature must be positive");
  }

  // 1. Task cross-entropy at T=1
  const standardProbs = softmax(studentLogits, 1.0);
  const ceLoss = -Math.log(Math.max(standardProbs[targetIndex], 1e-12));

  // 2. Softened distributions at T
  const studentSoft = softmax(studentLogits, temperature);
  const teacherSoft = softmax(teacherLogits, temperature);

  // 3. KL divergence: sum( p_t * (log(p_t) - log(p_s)) )
  let kl = 0;
  for (let i = 0; i < studentSoft.length; i++) {
    const pT = Math.max(teacherSoft[i], 1e-12);
    const pS = Math.max(studentSoft[i], 1e-12);
    kl += pT * (Math.log(pT) - Math.log(pS));
  }
  const kdLoss = kl * (temperature * temperature);

  const totalLoss = (1 - alpha) * ceLoss + alpha * kdLoss;

  return {
    ceLoss,
    kdLoss,
    totalLoss,
    studentProbs: studentSoft,
    teacherProbs: teacherSoft,
  };
}
