/**
 * Exercise 27.3: KL Divergence Loss for Distillation
 * Starter template.
 */

export interface DistillationLossResult {
  ceLoss: number;
  kdLoss: number;
  totalLoss: number;
  studentProbs: number[];
  teacherProbs: number[];
}

export function computeDistillationLoss(
  _studentLogits: number[],
  _teacherLogits: number[],
  _targetIndex: number,
  _temperature: number = 2.0,
  _alpha: number = 0.5,
): DistillationLossResult {
  // TODO: Compute softmax distributions, CE loss, KL divergence scaled by T^2, and combined loss
  return {
    ceLoss: 0,
    kdLoss: 0,
    totalLoss: 0,
    studentProbs: [],
    teacherProbs: [],
  };
}
