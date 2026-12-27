import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const ex = await load<typeof ExModule>("index");

// Qwen2.5-0.5B's shapes, from its config.json (checked 27 December 2026).
const QWEN_05B = {
  layers: 24,
  hidden: 896,
  heads: 14,
  kvHeads: 2,
  intermediate: 4864,
};
const ATTENTION = ["q_proj", "k_proj", "v_proj", "o_proj"];
const ALL_LINEAR = [...ATTENTION, "gate_proj", "up_proj", "down_proj"];

describe("Exercise 27.2: count what a LoRA adapter trains", () => {
  it("makes the key and value projections narrower with grouped-query attention", () => {
    const shapes = ex.linearShapes(QWEN_05B);
    expect(shapes.q_proj).toEqual([896, 896]);
    expect(shapes.k_proj).toEqual([896, 128]);
    expect(shapes.v_proj).toEqual([896, 128]);
  });

  it("uses the intermediate size for the MLP projections", () => {
    const shapes = ex.linearShapes(QWEN_05B);
    expect(shapes.gate_proj).toEqual([896, 4864]);
    expect(shapes.down_proj).toEqual([4864, 896]);
  });

  it("counts an attention-only adapter on Qwen", () => {
    expect(ex.loraTrainable(QWEN_05B, 16, ATTENTION)).toBe(2_162_688);
  });

  it("counts an adapter on every linear layer", () => {
    expect(ex.loraTrainable(QWEN_05B, 16, ALL_LINEAR)).toBe(8_798_208);
    expect(ex.loraTrainable(QWEN_05B, 8, ALL_LINEAR) * 2).toBe(
      ex.loraTrainable(QWEN_05B, 16, ALL_LINEAR),
    );
  });

  it("refuses an unknown module and a rank of zero", () => {
    expect(() => ex.loraTrainable(QWEN_05B, 16, ["query"])).toThrow();
    expect(() => ex.loraTrainable(QWEN_05B, 0, ATTENTION)).toThrow();
  });

  it("scales by alpha over r, or alpha over the root of r", () => {
    expect(ex.loraScale(32, 16)).toBeCloseTo(2, 10);
    expect(ex.loraScale(32, 16, true)).toBeCloseTo(8, 10);
    expect(ex.loraScale(32, 64)).toBeCloseTo(0.5, 10);
  });
});
