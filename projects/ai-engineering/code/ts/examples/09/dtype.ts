// EXAMPLE sizes. The 8-billion-parameter model is the one Transformers' quantization overview uses; the
// ONNX file sizes are the ones read from the Hugging Face Hub on 2026-11-19 (fact ch9-qwen-onnx-sizes).
const bitsPerWeight = { fp32: 32, fp16: 16, q8: 8, q4: 4 };

// #region footprint
function weightBytes(params: number, bits: number): number {
  return Math.ceil((params * bits) / 8); // weights only: no scales, no tokenizer, no activations
}
// #endregion footprint

console.log("8,000,000,000 parameters, weights only:");
for (const [dtype, bits] of Object.entries(bitsPerWeight)) {
  console.log(
    `  ${dtype.padEnd(5)}${(weightBytes(8e9, bits) / 1e9).toFixed(1).padStart(5)} GB`,
  );
}

const onnx = [
  ["fp32", 1993796793],
  ["fp16", 997354499],
  ["q8 (int8)", 512096557],
  ["q4", 786156820],
  ["q4f16", 483003582],
] as const;
console.log("onnx-community/Qwen2.5-0.5B-Instruct, file sizes:");
for (const [dtype, bytes] of onnx) {
  const share = ((bytes / onnx[0][1]) * 100).toFixed(0);
  console.log(
    `  ${dtype.padEnd(10)}${(bytes / 1e6).toFixed(1).padStart(7)} MB  ${share.padStart(3)}% of fp32`,
  );
}
