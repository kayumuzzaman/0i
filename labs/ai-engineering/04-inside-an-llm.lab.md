---
title: Run a language model by hand
minutes: 45
goal: Write the next-token loop, repair an attention row, reuse old work with a cache, and size the hardware for a mixture-of-experts model.
---
A language model is a loop around a function that scores tokens. In this lab you write the loop, look inside the function, and find out what each part costs.

The scores and vectors are the chapter's EXAMPLE data. They are small enough to check by hand, and the code you write around them is the same code a large model needs.

## code | loop | Write the next-token loop
see: mental-model

Write `generate(model, prompt, maxNew)`. `model(tokens)` returns one score for each token of `VOCABULARY`. In each round:

1. Score all the tokens so far, and take the highest score. On a tie, take the first.
2. Count that token as an output token. The end token counts too, because the model produced it.
3. If it is `END`, stop with `stopped: 'end'`. Do not add it to the text.
4. Otherwise append it and go on. After `maxNew` output tokens, stop with `stopped: 'limit'`.

Return `{ text, outputTokens, stopped }`, where `text` is the prompt and everything added to it, joined together.

```ts setup
const END = '<end>';
const VOCABULARY = [' sat', ' on', ' the', ' mat', '.', END];
type Model = (tokens: string[]) => number[];
interface Reply { text: string; outputTokens: number; stopped: 'end' | 'limit' }
// EXAMPLE scores from the chapter: a lookup on the last token stands in for the network.
const TABLE: Record<string, number[]> = {
  ' cat': [2.0, 0.1, 0.3, 0.2, 0.5, -1.0],
  ' sat': [-1.0, 2.5, 0.4, 0.1, 0.8, 0.0],
  ' on': [-1.0, -1.0, 3.0, 0.5, -0.5, -2.0],
  ' the': [0.2, -1.0, -2.0, 2.2, -1.0, -2.0],
  ' mat': [-0.5, 0.3, -1.0, -2.0, 2.4, 0.5],
  '.': [-2.0, -2.0, -1.0, -2.0, -2.0, 3.0],
};
const toy: Model = (tokens) => TABLE[tokens[tokens.length - 1]] ?? [0, 0, 0, 0, 0, 1];
```

```ts starter
function generate(model: Model, prompt: string[], maxNew: number): Reply {
  const scores = model(prompt);
  const best = scores.indexOf(Math.max(...scores));
  return { text: prompt.join('') + VOCABULARY[best], outputTokens: 1, stopped: 'end' };
}
```

```ts tests
test('The cat finds its mat', () => {
  assert.equal(generate(toy, ['The', ' cat'], 10).text, 'The cat sat on the mat.');
});
test('six rounds are six output tokens, the end token included', () => {
  assert.deepEqual(generate(toy, ['The', ' cat'], 10), { text: 'The cat sat on the mat.', outputTokens: 6, stopped: 'end' });
});
test('a small limit cuts the reply off', () => {
  assert.deepEqual(generate(toy, ['The', ' cat'], 3), { text: 'The cat sat on the', outputTokens: 3, stopped: 'limit' });
});
test('a reply can look finished and still be cut off', () => {
  assert.equal(generate(toy, ['The', ' cat'], 5).stopped, 'limit', 'after 5 tokens the text ends with a full stop, but the model never chose to end');
});
test('every round sees everything written so far', () => {
  const seen: string[] = [];
  generate((t) => { seen.push(t.join('')); return toy(t); }, ['The', ' cat'], 3);
  assert.deepEqual(seen, ['The cat', 'The cat sat', 'The cat sat on'], 'what the model was given in each round');
});
test('the prompt you were handed is not changed', () => {
  const prompt = ['The', ' cat'];
  generate(toy, prompt, 4);
  assert.deepEqual(prompt, ['The', ' cat']);
});
test('on a tie, the first token wins', () => {
  assert.equal(generate(() => [1, 1, 0, 0, 0, 0], ['The'], 1).text, 'The sat');
});
```

```ts solution
function generate(model: Model, prompt: string[], maxNew: number): Reply {
  const tokens = [...prompt];
  for (let outputTokens = 1; outputTokens <= maxNew; outputTokens += 1) {
    const scores = model(tokens);
    const next = VOCABULARY[scores.indexOf(Math.max(...scores))];
    if (next === END) return { text: tokens.join(''), outputTokens, stopped: 'end' };
    tokens.push(next);
  }
  return { text: tokens.join(''), outputTokens: maxNew, stopped: 'limit' };
}
```

```ts wrong | Forgets the end token on the bill
function generate(model: Model, prompt: string[], maxNew: number): Reply {
  const tokens = [...prompt];
  for (let made = 0; made < maxNew; made += 1) {
    const scores = model(tokens);
    const next = VOCABULARY[scores.indexOf(Math.max(...scores))];
    if (next === END) return { text: tokens.join(''), outputTokens: made, stopped: 'end' };
    tokens.push(next);
  }
  return { text: tokens.join(''), outputTokens: maxNew, stopped: 'limit' };
}
```

```ts wrong | Decides that the reply is complete because it ends with a full stop
function generate(model: Model, prompt: string[], maxNew: number): Reply {
  const tokens = [...prompt];
  for (let made = 1; made <= maxNew; made += 1) {
    const scores = model(tokens);
    const next = VOCABULARY[scores.indexOf(Math.max(...scores))];
    if (next === END) return { text: tokens.join(''), outputTokens: made, stopped: 'end' };
    tokens.push(next);
  }
  return { text: tokens.join(''), outputTokens: maxNew, stopped: tokens[tokens.length - 1] === '.' ? 'end' : 'limit' };
}
```

```ts wrong | Takes the last of two tied tokens
function generate(model: Model, prompt: string[], maxNew: number): Reply {
  const tokens = [...prompt];
  for (let outputTokens = 1; outputTokens <= maxNew; outputTokens += 1) {
    const scores = model(tokens);
    const next = VOCABULARY[scores.lastIndexOf(Math.max(...scores))];
    if (next === END) return { text: tokens.join(''), outputTokens, stopped: 'end' };
    tokens.push(next);
  }
  return { text: tokens.join(''), outputTokens: maxNew, stopped: 'limit' };
}
```

hint: Copy the prompt into a new array first. That array is both the input of the next round and the answer.
hint: Count at the moment you choose a token, before you test whether it is the end.
why: This loop explains three things at once: why output is billed per token, why a reply can stop in the middle, and why you must read the stop reason and never judge by how the text looks.

## code | compare | Compare two models with the same price
see: inference

Two providers both charge $2 per million input tokens and $10 per million output tokens. Your manager says the bill will be the same. Each provider counts tokens with its own tokenizer.

Write `compare(workload, models)`. For every model, add up the dollars for the whole workload, and return `{ name, usd }` for each, cheapest first. The system prompt is sent again with every request.

```ts setup
interface Workload { system: string; requests: { input: string; output: string }[] }
interface Priced { name: string; tokens: (text: string) => number; inputPerMTok: number; outputPerMTok: number }
const bytes = (s: string) => new TextEncoder().encode(s).length;
// Two toy tokenizers. North learned mostly English. South learned many scripts and has shorter English pieces.
const pieces = (s: string) => s.match(/ ?[A-Za-z]+|[^A-Za-z]/gu) ?? [];
const isWord = (p: string) => /[A-Za-z]/.test(p);
const north: Priced = { name: 'north', tokens: (s) => pieces(s).reduce((n, p) => n + (isWord(p) ? 1 : bytes(p)), 0), inputPerMTok: 2, outputPerMTok: 10 };
const south: Priced = { name: 'south', tokens: (s) => pieces(s).reduce((n, p) => n + (isWord(p) ? Math.ceil(p.length / 4) : 1), 0), inputPerMTok: 2, outputPerMTok: 10 };
```

```ts starter
function compare(workload: Workload, models: Priced[]): { name: string; usd: number }[] {
  // The spreadsheet version: about four characters to a token, for everyone.
  const chars = workload.requests.reduce((n, r) => n + r.input.length + r.output.length, 0);
  return models.map((m) => ({ name: m.name, usd: ((chars / 4) * m.inputPerMTok) / 1e6 }));
}
```

```ts tests
const english: Workload = { system: 'Answer from the handbook.', requests: [{ input: 'How many holidays does a new employee receive', output: 'Twenty five holidays every calendar year.' }] };
const japanese: Workload = { system: '社内規程に基づいて答えてください。', requests: [{ input: '新入社員の休暇は何日ですか。', output: '毎年二十五日です。' }] };
const letters: Priced = { name: 'letters', tokens: (s) => s.length, inputPerMTok: 2, outputPerMTok: 10 };
const usd = (w: Workload, m: Priced) => compare(w, [m])[0].usd;
test('input and output each have their own price', () => {
  assert.close(usd({ system: '', requests: [{ input: 'x'.repeat(1200), output: 'y'.repeat(300) }] }, letters), 0.0054, 1e-9, '1,200 input and 300 output tokens at $2 and $10');
});
test('the system prompt is paid for in every request', () => {
  const r = { input: 'x'.repeat(100), output: '' };
  assert.close(usd({ system: 's'.repeat(900), requests: [r, r, r] }, letters), 0.006, 1e-9, '3 requests of 900 + 100 input tokens');
});
test('for English text, north is cheaper', () => { assert.deepEqual(compare(english, [south, north]).map((r) => r.name), ['north', 'south']); });
test('for Japanese text, south is cheaper at the same price', () => {
  const result = compare(japanese, [north, south]);
  assert.deepEqual(result.map((r) => r.name), ['south', 'north']);
  assert.close(result[1].usd / result[0].usd, 3, 0.01, 'north pays for three bytes where south pays for one character');
});
```

```ts solution
function compare(workload: Workload, models: Priced[]): { name: string; usd: number }[] {
  return models
    .map((m) => {
      let usd = 0;
      for (const r of workload.requests) {
        const tokensIn = m.tokens(workload.system) + m.tokens(r.input);
        usd += (tokensIn * m.inputPerMTok + m.tokens(r.output) * m.outputPerMTok) / 1e6;
      }
      return { name: m.name, usd };
    })
    .sort((a, b) => a.usd - b.usd);
}
```

```ts wrong | Counts once, with the first model's tokenizer, and prices that count everywhere
function compare(workload: Workload, models: Priced[]): { name: string; usd: number }[] {
  const count = models[0].tokens;
  return models.map((m) => ({
    name: m.name,
    usd: workload.requests.reduce((sum, r) => sum + ((count(workload.system) + count(r.input)) * m.inputPerMTok + count(r.output) * m.outputPerMTok) / 1e6, 0),
  })).sort((a, b) => a.usd - b.usd);
}
```

```ts wrong | Pays for the system prompt only once
function compare(workload: Workload, models: Priced[]): { name: string; usd: number }[] {
  return models.map((m) => ({
    name: m.name,
    usd: workload.requests.reduce((sum, r) => sum + (m.tokens(r.input) * m.inputPerMTok + m.tokens(r.output) * m.outputPerMTok) / 1e6, (m.tokens(workload.system) * m.inputPerMTok) / 1e6),
  })).sort((a, b) => a.usd - b.usd);
}
```

hint: Call `m.tokens` inside the loop over models. A count belongs to one tokenizer.
hint: Tokens times the price per million, divided by 1,000,000, gives dollars.
why: The price list says the two are equal, and for Japanese text one costs three times the other. Compare cost per task on your own text, with each provider's own count.

## code | mask | Repair an attention row
see: attention

`attend(query, keys, position)` returns the weights with which one position looks at all the others. This version has the two faults from the chapter's failure table: its rows do not sum to 1, and it returns `NaN` when scores are large. Fix it:

- The score of a key is the dot product with the query, divided by the square root of the query's length.
- Every position **after** `position` gets a weight of exactly 0.
- The weights of the others sum to 1.

```ts setup
// EXAMPLE vectors from the chapter, one key per token of "The cat sat because it was tired".
const KEYS = [[0.1, 0.0], [1.0, 0.2], [0.2, 1.0], [0.0, 0.3], [0.6, 0.1], [0.3, 0.6], [0.8, 0.9]];
const IT = [2.0, 0.5]; // the query of " it", at position 4
```

```ts starter
function attend(query: number[], keys: number[][], position: number): number[] {
  const scale = Math.sqrt(query.length);
  const scores = keys.map((key) => key.reduce((sum, k, i) => sum + k * query[i], 0) / scale);
  const powers = scores.map((s) => Math.exp(s));
  const total = powers.reduce((a, b) => a + b, 0);
  const weights = powers.map((p) => p / total);
  return weights.map((w, j) => (j <= position ? w : 0)); // hide the future
}
```

```ts tests
const sum = (row: number[]) => row.reduce((a, b) => a + b, 0);
test('" it" looks mostly at " cat", as in the chapter', () => {
  const row = attend(IT, KEYS, 4).map((w) => Number(w.toFixed(3)));
  assert.deepEqual(row, [0.105, 0.402, 0.172, 0.101, 0.22, 0, 0]);
});
test('each row sums to 1, also the short ones', () => {
  for (let p = 0; p < KEYS.length; p += 1) assert.close(sum(attend(IT, KEYS, p)), 1, 1e-9, `row ${p}: some weight went to hidden positions`);
});
test('the first token can only look at itself', () => { assert.deepEqual(attend(IT, KEYS, 0), [1, 0, 0, 0, 0, 0, 0]); });
test('changing a later token changes nothing', () => {
  const changed = KEYS.map((k, j) => (j === 6 ? [50, 50] : k));
  assert.deepEqual(attend(IT, changed, 4), attend(IT, KEYS, 4), 'the row of position 4 depends on position 6');
});
test('large scores do not become NaN', () => {
  const row = attend([2000, 500], KEYS, 4);
  assert.ok(row.every(Number.isFinite), `the weights are ${row.join(', ')}`);
  assert.close(row[1], 1, 1e-9);
});
```

```ts solution
function attend(query: number[], keys: number[][], position: number): number[] {
  const scale = Math.sqrt(query.length);
  const scores = keys.slice(0, position + 1).map((key) => key.reduce((sum, k, i) => sum + k * query[i], 0) / scale);
  const top = Math.max(...scores);
  const powers = scores.map((s) => Math.exp(s - top));
  const total = powers.reduce((a, b) => a + b, 0);
  return keys.map((_, j) => (j <= position ? powers[j] / total : 0));
}
```

```ts wrong | Subtracts the maximum and still masks after the softmax
function attend(query: number[], keys: number[][], position: number): number[] {
  const scale = Math.sqrt(query.length);
  const scores = keys.map((key) => key.reduce((sum, k, i) => sum + k * query[i], 0) / scale);
  const top = Math.max(...scores);
  const powers = scores.map((s) => Math.exp(s - top));
  const total = powers.reduce((a, b) => a + b, 0);
  return powers.map((p, j) => (j <= position ? p / total : 0));
}
```

```ts wrong | Gives hidden positions a score of 0, which is not a weight of 0
function attend(query: number[], keys: number[][], position: number): number[] {
  const scale = Math.sqrt(query.length);
  const scores = keys.map((key, j) => (j <= position ? key.reduce((sum, k, i) => sum + k * query[i], 0) / scale : 0));
  const top = Math.max(...scores);
  const powers = scores.map((s) => Math.exp(s - top));
  const total = powers.reduce((a, b) => a + b, 0);
  return powers.map((p) => p / total);
}
```

hint: Hide the future before the softmax. A score of minus infinity becomes a weight of 0, and so does a score you leave out.
hint: `Math.exp(1000)` is `Infinity`, and `Infinity / Infinity` is `NaN`. Subtract the row's highest score first; the result of a softmax does not change.
why: Masking after the softmax hides the future tokens and keeps their influence: they still took a share of the total. In training that is a leak, and the model learns to use it.

## code | cache | Stop doing old work again
see: attention

The mask has a useful side effect. No later token can change an earlier one, so the key and the value of a token never change once they are computed. That is the KV cache.

Finish the class `Decoder`. `push(x)` receives the vector of the next token and returns the attention output for that newest position: the weighted sum of all values so far. Compute the key and the value of each token **once**. Two decoders are two conversations, so they must not share anything.

`toQ`, `toK`, `toV` and `weightsOf(query, keys)` are given. `work.kv` counts the calls of `toK` and `toV`.

```ts setup
const work = { kv: 0 };
const mix = (x: number[], m: number[][]) => m[0].map((_, c) => x.reduce((s, v, r) => s + v * m[r][c], 0));
const toQ = (x: number[]) => mix(x, [[1, 0.5], [-0.5, 1]]);
const toK = (x: number[]) => { work.kv += 1; return mix(x, [[0.8, -0.2], [0.3, 1.1]]); };
const toV = (x: number[]) => { work.kv += 1; return mix(x, [[2, 0], [0, 3]]); };
function weightsOf(query: number[], keys: number[][]): number[] {
  const scores = keys.map((k) => k.reduce((s, v, i) => s + v * query[i], 0) / Math.sqrt(query.length));
  const top = Math.max(...scores);
  const powers = scores.map((s) => Math.exp(s - top));
  const total = powers.reduce((a, b) => a + b, 0);
  return powers.map((p) => p / total);
}
```

```ts starter
class Decoder {
  private inputs: number[][] = [];

  push(x: number[]): number[] {
    // Correct, and it starts from zero for every single token.
    this.inputs.push(x);
    const keys = this.inputs.map(toK);
    const values = this.inputs.map(toV);
    const weights = weightsOf(toQ(x), keys);
    return values[0].map((_, c) => weights.reduce((s, w, j) => s + w * values[j][c], 0));
  }
}
```

```ts tests
const token = (i: number) => [Math.sin(i + 1), Math.cos(2 * i)];
// The slow way, used as the reference.
function reference(n: number): number[] {
  const xs = Array.from({ length: n }, (_, i) => token(i));
  const weights = weightsOf(toQ(xs[n - 1]), xs.map(toK));
  const values = xs.map(toV);
  return [0, 1].map((c) => weights.reduce((s, w, j) => s + w * values[j][c], 0));
}
const near = (a: number[], b: number[], msg: string) => b.forEach((v, i) => assert.close(a[i], v, 1e-9, msg));
test('the output is the same as without a cache', () => {
  const d = new Decoder();
  for (let n = 1; n <= 12; n += 1) near(d.push(token(n - 1)), reference(n), `output for token ${n}`);
});
test('50 tokens need 50 keys and 50 values', () => {
  const d = new Decoder();
  work.kv = 0;
  for (let i = 0; i < 50; i += 1) d.push(token(i));
  assert.equal(work.kv, 100, 'calls of toK and toV; starting over each time takes 2,550');
});
test('a second conversation starts empty', () => {
  const a = new Decoder();
  a.push(token(5)); a.push(token(6));
  near(new Decoder().push(token(0)), reference(1), 'the first token of a new conversation saw another conversation');
});
```

```ts solution
class Decoder {
  private keys: number[][] = [];
  private values: number[][] = [];

  push(x: number[]): number[] {
    this.keys.push(toK(x));
    this.values.push(toV(x));
    const weights = weightsOf(toQ(x), this.keys);
    return this.values[0].map((_, c) => weights.reduce((s, w, j) => s + w * this.values[j][c], 0));
  }
}
```

```ts wrong | Keeps one cache for everybody, so conversations leak into each other
const allKeys: number[][] = [];
const allValues: number[][] = [];
class Decoder {
  push(x: number[]): number[] {
    allKeys.push(toK(x));
    allValues.push(toV(x));
    const weights = weightsOf(toQ(x), allKeys);
    return allValues[0].map((_, c) => weights.reduce((s, w, j) => s + w * allValues[j][c], 0));
  }
}
```

```ts wrong | Caches the keys and computes every value again
class Decoder {
  private inputs: number[][] = [];
  private keys: number[][] = [];
  push(x: number[]): number[] {
    this.inputs.push(x);
    this.keys.push(toK(x));
    const values = this.inputs.map(toV);
    const weights = weightsOf(toQ(x), this.keys);
    return values[0].map((_, c) => weights.reduce((s, w, j) => s + w * values[j][c], 0));
  }
}
```

hint: Keep two arrays in the object, one for keys and one for values, and add one entry to each per call.
hint: The query is needed only once, for the newest token, so there is nothing to store for it.
why: Without the cache the work for a reply grows with the square of its length. With it, each new token costs one key, one value and one row. The price is memory: the cache grows with every token of every open conversation, and Chapter 28 shows that it is often what fills the GPU.

## number | moe | Size the machine for a mixture of experts
see: experts

DeepSeek-V3 has 671 billion parameters in total, and 37 billion of them are active for each token. Work out what it takes to load it. Use 1 GB = 1,000,000,000 bytes, and count the weights only.

field: Weights at 8 bits (1 byte) per parameter || 671 || 1% || GB
field: The same weights at 16 bits per parameter || 1342 || 1% || GB
field: GPUs with 80 GB each that you need at least, at 8 bits || 9 || 0 || GPUs
field: Share of the parameters that work on one token || 5.5 || 3% || percent

hint: Any expert may be chosen for the next token, so all 671 billion have to be in memory.
hint: 671 / 80 is a little more than 8. You cannot buy a part of a GPU.
hint: 37 / 671 as a percentage.
why: The two numbers answer two different questions. The total decides whether the model fits, and the active count decides roughly how much work a token takes. Someone who plans with 37 billion orders one GPU and cannot even load the file. The KV cache and working memory come on top.
