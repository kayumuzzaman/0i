"""EXAMPLE sizes. The 8-billion-parameter model is the one Transformers' quantization overview uses; the
ONNX file sizes are the ones read from the Hugging Face Hub on 2026-11-19 (fact ch9-qwen-onnx-sizes)."""

bits_per_weight = {"fp32": 32, "fp16": 16, "q8": 8, "q4": 4}


# region footprint
def weight_bytes(params: int, bits: int) -> int:
    return -(-params * bits // 8)  # weights only: no scales, no tokenizer, no activations


# endregion footprint


print("8,000,000,000 parameters, weights only:")
for dtype, bits in bits_per_weight.items():
    print(f"  {dtype:<5}{weight_bytes(8_000_000_000, bits) / 1e9:5.1f} GB")

onnx = [
    ("fp32", 1993796793),
    ("fp16", 997354499),
    ("q8 (int8)", 512096557),
    ("q4", 786156820),
    ("q4f16", 483003582),
]
print("onnx-community/Qwen2.5-0.5B-Instruct, file sizes:")
for dtype, size in onnx:
    share = size / onnx[0][1] * 100
    print(f"  {dtype:<10}{size / 1e6:7.1f} MB  {share:3.0f}% of fp32")
