import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/curator.ts";

const labMod = await load<typeof LabModule>("curator");

describe("Lab 27: Dataset Curator and Evaluator", () => {
  const sample1: LabModule.ConversationSample = {
    id: "conv-1",
    messages: [
      { role: "system", content: "You are a helpful tutor." },
      { role: "user", content: "What is distillation?" },
      {
        role: "assistant",
        content: "Distillation transfers knowledge from teacher to student.",
      },
    ],
  };

  const sample2: LabModule.ConversationSample = {
    id: "conv-2",
    messages: [
      { role: "user", content: "Explain LoRA in one sentence." },
      { role: "assistant", content: "" }, // empty turn to strip
      {
        role: "assistant",
        content: "LoRA freezes weights and trains low-rank adapters.",
      },
    ],
  };

  const sample3Duplicate: LabModule.ConversationSample = {
    id: "conv-3-dup",
    messages: [
      { role: "system", content: "You are a helpful tutor." },
      { role: "user", content: "What is distillation?" },
      {
        role: "assistant",
        content: "Distillation transfers knowledge from teacher to student.",
      },
    ],
  };

  const sample4Empty: LabModule.ConversationSample = {
    id: "conv-4-empty",
    messages: [
      { role: "user", content: "   " },
      { role: "assistant", content: "" },
    ],
  };

  it("Checkpoint 1: ingests raw pairs, strips empty turns/duplicates, and converts to ChatML", () => {
    const curator = new labMod.DatasetCurator();
    const result = curator.ingestAndCurate([
      sample1,
      sample2,
      sample3Duplicate,
      sample4Empty,
    ]);

    expect(result.cleaned.length).toBe(2);
    expect(result.removedCount).toBe(2);
    expect(result.chatml.length).toBe(2);

    // Formatted ChatML structure
    const chatml0 = result.chatml[0];
    expect(chatml0).toContain(
      "<|im_start|>system\nYou are a helpful tutor.<|im_end|>",
    );
    expect(chatml0).toContain(
      "<|im_start|>user\nWhat is distillation?<|im_end|>",
    );
    expect(chatml0).toContain(
      "<|im_start|>assistant\nDistillation transfers knowledge from teacher to student.<|im_end|>",
    );

    // Check second sample stripped empty turn
    expect(result.cleaned[1].messages.length).toBe(2);
    expect(result.chatml[1]).not.toContain("<|im_start|>assistant\n<|im_end|>");
  });

  it("Checkpoint 2: validates schema turns and performs deterministic train/validation split", () => {
    const curator = new labMod.DatasetCurator();

    // Schema validation
    expect(curator.validateSchema(sample1)).toBe(true);
    expect(curator.validateSchema(sample4Empty)).toBe(false);

    const missingAssistant: LabModule.ConversationSample = {
      messages: [{ role: "user", content: "Hello" }],
    };
    expect(curator.validateSchema(missingAssistant)).toBe(false);

    const missingUser: LabModule.ConversationSample = {
      messages: [
        { role: "system", content: "System prompt" },
        { role: "assistant", content: "How can I help?" },
      ],
    };
    expect(curator.validateSchema(missingUser)).toBe(false);

    // Deterministic split (80/20 default)
    const samples: LabModule.ConversationSample[] = Array.from(
      { length: 10 },
      (_, i) => ({
        id: `sample-${i}`,
        messages: [
          { role: "user", content: `Question ${i}` },
          { role: "assistant", content: `Answer ${i}` },
        ],
      }),
    );

    const split1 = curator.splitTrainVal(samples, 0.8, 42);
    const split2 = curator.splitTrainVal(samples, 0.8, 42);

    expect(split1.train.length).toBe(8);
    expect(split1.val.length).toBe(2);
    // Determinism test
    expect(split1.train.map((s) => s.id)).toEqual(
      split2.train.map((s) => s.id),
    );
    expect(split1.val.map((s) => s.id)).toEqual(split2.val.map((s) => s.id));
  });

  it("Checkpoint 3: evaluates distillation loss combining Cross-Entropy and KL divergence", () => {
    const curator = new labMod.DatasetCurator();

    const studentLogits = [2.0, 1.0, 0.1];
    const teacherLogits = [3.0, 1.5, 0.2];
    const targetLabel = 0;
    const temperature = 2.0;
    const alpha = 0.5;

    const loss = curator.evaluateDistillationLoss(
      studentLogits,
      teacherLogits,
      targetLabel,
      temperature,
      alpha,
    );

    expect(loss.ceLoss).toBeCloseTo(0.417, 3);
    expect(loss.kl).toBeCloseTo(0.0148, 3);
    expect(loss.scaledKl).toBeCloseTo(0.0592, 3);
    expect(loss.totalLoss).toBeCloseTo(0.2381, 3);
  });

  it("Checkpoint 4: runs a genuine distillation loop against a deterministic teacher", () => {
    const teacher = new labMod.DeterministicTeacher({
      vocabSize: 6,
      hiddenDim: 6,
      seed: 3,
    });
    const samples = Array.from({ length: 8 }, (_, i) => ({
      input: [i % 6, (i + 1) % 6],
      target: i % 6,
    }));

    const run = labMod.runDistillationLoop(samples, teacher, 12, 0.5, 2.0, 0.5);
    expect(run.lossHistory.length).toBe(12);
    const firstLoss = run.lossHistory[0];
    if (firstLoss === undefined) throw new Error("loss history is empty");
    expect(run.finalLoss).toBeLessThan(firstLoss);
    expect(run.converged).toBe(true);

    // The teacher is a pinned fixture: same input + seed give identical logits,
    // and the whole loop is reproducible.
    expect(teacher.logits([1, 2])).toEqual(teacher.logits([1, 2]));
    expect(
      labMod.runDistillationLoop(samples, teacher, 12, 0.5, 2.0, 0.5)
        .lossHistory,
    ).toEqual(run.lossHistory);

    // Changing the teacher seed changes the measured loss trajectory.
    const otherTeacher = new labMod.DeterministicTeacher({
      vocabSize: 6,
      hiddenDim: 6,
      seed: 17,
    });
    expect(otherTeacher.logits([1, 2])).not.toEqual(teacher.logits([1, 2]));
    expect(
      labMod.runDistillationLoop(samples, otherTeacher, 12, 0.5, 2.0, 0.5)
        .lossHistory,
    ).not.toEqual(run.lossHistory);
  });
});
