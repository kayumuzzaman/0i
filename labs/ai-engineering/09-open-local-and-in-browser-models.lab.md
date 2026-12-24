---
title: Run a model where the data is
minutes: 35
goal: Repair a prompt for the model's own chat format, pick a download that fits, fall back when WebGPU is missing, and read local speed and memory numbers.
---
A customer will not let Lore send their documents to a provider. The model has to run on their laptops or in their browsers, and now the chat format, the memory budget and the device are your problem.

No model is run or downloaded here. The file sizes are the chapter's listing of `onnx-community/Qwen2.5-0.5B-Instruct`.

## text | template | Repair the prompt the model receives
see: templates

The model was trained on the `im_start` format: each message is `<|im_start|>`, the role, a newline, the content, `<|im_end|>` and a newline. The prompt must end with an open assistant turn. Its replies ignore the system message and continue the user's sentence.

This model's template adds no `<s>` token at the start. Repair the whole prompt, keeping the words of both messages.

```text starter
<s><s><|system|>
Answer in one sentence.</s>
<|im_start|>user
What does quantisation do?<|im_end|>
```

```ts tests
const text = () => answer.replace(/\r\n/g, '\n').replace(/^\s+/, '').replace(/\n+$/, '\n');
test('no control token from another format is left', () => {
  assert.deepEqual(['<s>', '</s>', '<|system|>', '[INST]'].filter((t) => answer.includes(t)), [], 'these are just odd text to this model');
});
test('the system message is a turn of its own, first', () => {
  assert.ok(text().startsWith('<|im_start|>system\nAnswer in one sentence.<|im_end|>\n'), 'the prompt should start with the system turn');
});
test('the user turn follows it', () => {
  assert.match(text(), /<\|im_end\|>\n<\|im_start\|>user\nWhat does quantisation do\?<\|im_end\|>\n/);
});
test('the prompt ends with an open assistant turn', () => {
  assert.ok(text().endsWith('<|im_end|>\n<|im_start|>assistant\n') || text().endsWith('<|im_end|>\n<|im_start|>assistant'), 'without the generation prompt the model continues your message instead of answering');
});
```

```text solution
<|im_start|>system
Answer in one sentence.<|im_end|>
<|im_start|>user
What does quantisation do?<|im_end|>
<|im_start|>assistant
```

```text wrong | Fixes the tokens and forgets the generation prompt
<|im_start|>system
Answer in one sentence.<|im_end|>
<|im_start|>user
What does quantisation do?<|im_end|>
```

```text wrong | Keeps a start token that the tokenizer will treat as text here
<s><|im_start|>system
Answer in one sentence.<|im_end|>
<|im_start|>user
What does quantisation do?<|im_end|>
<|im_start|>assistant
```

hint: Three turns begin with `<|im_start|>`: system, user and assistant. Only two of them are closed.
why: A wrong template looks like a bad model. Render the prompt and read it before you blame the weights.

## code | variant | Pick the file that fits
see: quantisation

The page has a download budget. Write `pick(files, budgetBytes)`. From the files whose size is at most the budget, return the `dtype` with the **most precision**. Precision is given by `bits`. Among equal precision, take the smaller file. If nothing fits, return `null`.

```ts setup
interface File { dtype: string; bits: number; bytes: number }
const FILES: File[] = [
  { dtype: 'fp32', bits: 32, bytes: 1_993_796_793 },
  { dtype: 'fp16', bits: 16, bytes: 997_354_499 },
  { dtype: 'q8', bits: 8, bytes: 512_096_557 },
  { dtype: 'q4', bits: 4, bytes: 786_156_820 },
  { dtype: 'q4f16', bits: 4, bytes: 483_003_582 },
];
```

```ts starter
function pick(files: File[], budgetBytes: number): string | null {
  // Fewer bits is surely a smaller file, so walk down from fp32 by name.
  const order = ['fp32', 'fp16', 'q8', 'q4', 'q4f16'];
  const rough: Record<string, number> = { fp32: 2e9, fp16: 1e9, q8: 500e6, q4: 250e6, q4f16: 250e6 };
  return order.find((d) => rough[d]! <= budgetBytes) ?? null;
}
```

```ts tests
test('plenty of room takes full precision', () => { assert.equal(pick(FILES, 3e9), 'fp32'); });
test('600 MB takes q8, the most precise file that fits', () => { assert.equal(pick(FILES, 600e6), 'q8'); });
test('800 MB: q8 fits and beats the bigger q4 file', () => { assert.equal(pick(FILES, 800e6), 'q8', 'the q4 file is larger and holds less precision'); });
test('500 MB: the real q4 file does not fit, q4f16 does', () => { assert.equal(pick(FILES, 500e6), 'q4f16', 'read the listed size, not the dtype name'); });
test('300 MB fits nothing', () => { assert.equal(pick(FILES, 300e6), null, 'say so, so that the page can use a server instead'); });
test('a file that is exactly the budget fits', () => { assert.equal(pick(FILES, 483_003_582), 'q4f16'); });
test('the order of the list does not matter', () => { assert.equal(pick([...FILES].reverse(), 600e6), 'q8'); });
test('with equal precision, the smaller file wins, in any order', () => {
  assert.equal(pick(FILES.slice(3), 800e6), 'q4f16');
  assert.equal(pick(FILES.slice(3).reverse(), 800e6), 'q4f16');
});
```

```ts solution
function pick(files: File[], budgetBytes: number): string | null {
  const fits = files.filter((f) => f.bytes <= budgetBytes).sort((a, b) => b.bits - a.bits || a.bytes - b.bytes);
  return fits[0]?.dtype ?? null;
}
```

```ts wrong | Takes the biggest file that fits, as if bytes meant precision
function pick(files: File[], budgetBytes: number): string | null {
  const fits = files.filter((f) => f.bytes <= budgetBytes).sort((a, b) => b.bytes - a.bytes);
  return fits[0]?.dtype ?? null;
}
```

hint: Filter by `bytes` first, then sort what is left by `bits`, highest first.
why: The q4 file is larger than the q8 file. A dtype name is not a size ranking, so a download plan has to come from the real listing.

## code | device | Fall back when WebGPU is not there
see: browser

Write `pickDevice(nav)`. Return `'webgpu'` only if `nav.gpu` exists **and** `await nav.gpu.requestAdapter()` gives an adapter. In every other case return `'wasm'`, including when the request fails with an error.

```ts setup
interface Nav { gpu?: { requestAdapter(): Promise<object | null> } }
```

```ts starter
async function pickDevice(nav: Nav): Promise<'webgpu' | 'wasm'> {
  return nav.gpu ? 'webgpu' : 'wasm';
}
```

```ts tests
test('a browser with an adapter uses WebGPU', async () => { assert.equal(await pickDevice({ gpu: { requestAdapter: async () => ({}) } }), 'webgpu'); });
test('a browser without navigator.gpu uses WASM', async () => { assert.equal(await pickDevice({}), 'wasm'); });
test('navigator.gpu with no adapter is not support', async () => { assert.equal(await pickDevice({ gpu: { requestAdapter: async () => null } }), 'wasm'); });
test('a failing request is not a crash', async () => {
  assert.equal(await pickDevice({ gpu: { requestAdapter: async () => { throw new Error('blocked'); } } }), 'wasm');
});
```

```ts solution
async function pickDevice(nav: Nav): Promise<'webgpu' | 'wasm'> {
  try {
    return (await nav.gpu?.requestAdapter()) ? 'webgpu' : 'wasm';
  } catch {
    return 'wasm';
  }
}
```

```ts wrong | Asks for the adapter and does not wait for the answer
async function pickDevice(nav: Nav): Promise<'webgpu' | 'wasm'> {
  const request = nav.gpu?.requestAdapter().catch(() => null);
  return request ? 'webgpu' : 'wasm';
}
```

hint: `requestAdapter` returns a promise, and a promise is always truthy. Await it.
why: Some of your users have no WebGPU. Without the second check they get a model that never loads, with no explanation.

## number | counters | Read the numbers a local model gives you
see: ollama

Ollama's last stream line reports `eval_count: 90` and `eval_duration: 2250000000`. The customer also asks about a model with 3 billion parameters stored at 4 bits.

field: Generation speed || 40 || 1% || tokens/s
field: Memory for the 3 billion weights alone, at 4 bits || 1.5 || 2% || GB
field: The same weights in bf16 (16 bits) || 6 || 2% || GB

hint: `eval_duration` is in nanoseconds. A byte has 8 bits.
why: These are floors. The real file, the context and the runtime all need more, so measure on the machine before you promise a size.
