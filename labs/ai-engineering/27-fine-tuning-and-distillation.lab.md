---
title: Curate a training set, mask the loss and distil a teacher
minutes: 45
goal: Split data without leaking, size LoRA against full fine-tuning, train on the reply only and write the distillation loss with its T².
---
Kestrel wants a small model that triages tickets as well as a large one does. Three things decide whether the run is worth anything: the data, the memory and the loss.

The logits and the tokens are a few numbers in the page. Nothing is trained on a GPU and no model is called.

## code | curate | Split without leaking
see: data

Write `curate(rows)`. Return `{ train, val }`.

1. Drop rows whose `user` or `assistant` text is empty after trimming.
2. Drop duplicates, **before** splitting. Two rows are duplicates when their `user` texts match after trimming, lower-casing and collapsing runs of spaces. Keep the first.
3. Of what is left, in order, the first 80% (rounded down) is `train` and the rest is `val`.

```ts setup
interface Row { user: string; assistant: string }
const row = (user: string, assistant = 'ok'): Row => ({ user, assistant });
const ROWS: Row[] = [
  row('reset my password'), row('export is broken'), row('  '), row('Reset  my PASSWORD '), row('charge twice'),
  row('sso fails', ''), row('slow search'), row('export is broken'), row('delete account'),
];
```

```ts starter
function curate(rows: Row[]) {
  const cut = Math.floor(rows.length * 0.8);
  return { train: rows.slice(0, cut), val: rows.slice(cut) };
}
```

```ts tests
test('empty rows are gone', () => {
  const { train, val } = curate(ROWS);
  assert.ok([...train, ...val].every((r) => r.user.trim() && r.assistant.trim()));
});
test('nothing in validation was also seen in training', () => {
  const key = (r: Row) => r.user.trim().toLowerCase().replace(/\s+/g, ' ');
  const { train, val } = curate(ROWS);
  const seen = new Set(train.map(key));
  assert.ok(val.every((r) => !seen.has(key(r))), 'a repeated example in val is a leak');
  assert.equal(train.length + val.length, 5);
});
test('the split is 80/20 and repeatable', () => {
  const { train, val } = curate(ROWS);
  assert.deepEqual([train.length, val.length], [4, 1]);
  assert.deepEqual(val, [ROWS[8]]);
});
test('the first complete copy is kept, and the cut is rounded down', () => {
  const rows = [row('sso fails', '  '), row('sso fails', 'check the certificate'), row('SSO fails', 'try again'), ...['a', 'b', 'c', 'd', 'e', 'f'].map((u) => row(u))];
  const { train, val } = curate(rows);
  assert.equal(train[0]?.assistant, 'check the certificate', 'drop the empty row first, then keep the first of the copies');
  assert.deepEqual([train.length, val.length], [5, 2], '80% of 7 is 5.6, rounded down');
});
```

```ts solution
function curate(rows: Row[]) {
  const seen = new Set<string>();
  const clean = rows.filter((r) => {
    const key = r.user.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!key || !r.assistant.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const cut = Math.floor(clean.length * 0.8);
  return { train: clean.slice(0, cut), val: clean.slice(cut) };
}
```

```ts wrong | Removes duplicates inside each split, after splitting
function curate(rows: Row[]) {
  const dedupe = (list: Row[]) => {
    const seen = new Set<string>();
    return list.filter((r) => {
      const key = r.user.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!key || !r.assistant.trim() || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const cut = Math.floor(rows.length * 0.8);
  return { train: dedupe(rows.slice(0, cut)), val: dedupe(rows.slice(cut)) };
}
```

```ts wrong | Marks a question as seen before it looks for an answer, so the good copy is lost
function curate(rows: Row[]) {
  const seen = new Set<string>();
  const clean = rows.filter((r) => {
    const key = r.user.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return r.assistant.trim() !== '';
  });
  const cut = Math.floor(clean.length * 0.8);
  return { train: clean.slice(0, cut), val: clean.slice(cut) };
}
```

hint: Clean the whole list first, then cut it.
why: A validation example the model trained on makes the score measure memory, not skill.

## number | memory | Full fine-tuning against LoRA
see: lora
A model has 7,000,000,000 parameters in FP32 (4 bytes each). Full fine-tuning with AdamW holds, for every parameter, the weight, its gradient and two moments.

With LoRA the base weights are frozen (still in memory, 4 bytes each) and there are 40,000,000 adapter parameters, each with all four values. Ignore activations. Use 1 GB = 1,000,000,000 bytes.

field: Memory for full fine-tuning || 112 || 0.5 || GB
field: Memory with LoRA || 28.64 || 0.1 || GB
hint: Full: 7e9 × 16 bytes. LoRA: 7e9 × 4 bytes for the frozen base, plus 40e6 × 16 bytes.
why: LoRA removes almost all of the training state. The base model itself still has to fit, which is why it is often combined with a smaller number format.

## code | mask | Train on the reply only
see: data

The model's chat template lays a conversation out as text, and the loss should be computed only on the reply the model must write. Write `labels(prompt, reply)`: encode the whole conversation (`render([...prompt, reply], false)`), and return one label per token, `-100` for every token of the prompt as rendered with the generation prompt (`render(prompt, true)`), and the token's own id after that. Throw if the full text does not start with that prompt text.

```ts setup
interface Msg { role: string; content: string }
function render(messages: Msg[], addGenerationPrompt: boolean): string {
  let out = messages[0]?.role === 'system' ? '' : '<|im_start|>system\nYou are Qwen, created by Alibaba Cloud. You are a helpful assistant.<|im_end|>\n';
  for (const m of messages) out += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`;
  return addGenerationPrompt ? out + '<|im_start|>assistant\n' : out;
}
const vocab = new Map<string, number>();
function encode(text: string): number[] {
  return (text.match(/<\|im_start\|>|<\|im_end\|>|\w+|\s|[^\w\s]/g) ?? []).map((t) => {
    if (!vocab.has(t)) vocab.set(t, vocab.size + 1);
    return vocab.get(t)!;
  });
}
const decode = (ids: number[]) => ids.map((i) => [...vocab].find(([, v]) => v === i)![0]).join('');
const PROMPT: Msg[] = [{ role: 'system', content: 'Reply with JSON.' }, { role: 'user', content: 'Export is broken' }];
const REPLY: Msg = { role: 'assistant', content: '{"category":"bug"}' };
```

```ts starter
function labels(prompt: Msg[], reply: Msg): number[] {
  return encode(render([...prompt, reply], false));
}
```

```ts tests
test('every label is -100 or the token itself', () => {
  const ids = encode(render([...PROMPT, REPLY], false));
  const out = labels(PROMPT, REPLY);
  assert.equal(out.length, ids.length);
  assert.ok(out.every((l, i) => l === -100 || l === ids[i]));
});
test('only the reply and its end marker are trained', () => {
  const out = labels(PROMPT, REPLY);
  assert.equal(decode(out.filter((l) => l !== -100)), '{"category":"bug"}<|im_end|>\n', 'the assistant header belongs to the prompt');
});
test('the default system turn is masked too', () => {
  const out = labels(PROMPT.slice(1), REPLY);
  assert.ok(!decode(out.filter((l) => l !== -100)).includes('Qwen'));
});
test('a reply that does not continue the prompt text is refused', () => {
  const notAReply: Msg = { role: 'user', content: 'Any news?' };
  assert.throws(() => labels(PROMPT, notAReply), undefined, 'the prompt text ends with the assistant header, and a user turn does not start with it');
});
```

```ts solution
function labels(prompt: Msg[], reply: Msg): number[] {
  const head = render(prompt, true);
  const full = render([...prompt, reply], false);
  if (!full.startsWith(head)) throw new Error('the prompt renders differently once the reply is added');
  const n = encode(head).length;
  return encode(full).map((id, i) => (i < n ? -100 : id));
}
```

```ts wrong | Masks the prompt without the generation prompt, so the assistant header is trained
function labels(prompt: Msg[], reply: Msg): number[] {
  const n = encode(render(prompt, false)).length;
  return encode(render([...prompt, reply], false)).map((id, i) => (i < n ? -100 : id));
}
```

```ts wrong | Masks the reply instead of the prompt
function labels(prompt: Msg[], reply: Msg): number[] {
  const n = encode(render(prompt, true)).length;
  return encode(render([...prompt, reply], false)).map((id, i) => (i < n ? id : -100));
}
```

```ts wrong | Never checks that the full text starts with the prompt text
function labels(prompt: Msg[], reply: Msg): number[] {
  const n = encode(render(prompt, true)).length;
  return encode(render([...prompt, reply], false)).map((id, i) => (i < n ? -100 : id));
}
```

hint: Render the prompt with the generation prompt; it ends where the model starts writing. Mask that many tokens.
why: With the loss on every token, most of the gradient teaches the model to predict the ticket it is given, not the triage it must write.

## code | distil | The distillation loss
see: distillation

Write `loss(student, teacher, label, T, alpha)` on logits:

- `softmax(z / T)` for both at temperature `T`,
- `kl` = Σ p · ln(p / q), with p from the **teacher** and q from the student,
- `ce` = −ln of the student's probability of `label` at temperature **1**,
- return `alpha · T² · kl + (1 − alpha) · ce`.

```ts setup
const TEACHER = [4, 2, 0];
const STUDENT = [1, 2, 0];
```

```ts starter
function loss(student: number[], teacher: number[], label: number, T: number, alpha: number): number {
  return 0;
}
```

```ts tests
test('with alpha 0 it is plain cross-entropy at temperature 1', () => {
  assert.close(loss(STUDENT, TEACHER, 0, 5, 0), 1.4076059, 1e-6);
});
test('a student equal to the teacher has no soft-target loss', () => {
  assert.close(loss(TEACHER, TEACHER, 0, 2, 1), 0, 1e-12);
});
test('the soft term carries the T squared', () => {
  assert.close(loss(STUDENT, TEACHER, 0, 2, 1), 1.0821, 5e-4);
});
test('both terms are weighted', () => {
  assert.close(loss(STUDENT, TEACHER, 0, 2, 0.5), 1.2449, 5e-4);
});
test('the label picks the answer to score', () => {
  assert.close(loss(STUDENT, TEACHER, 1, 5, 0), 0.4076059, 1e-6);
});
```

```ts solution
function loss(student: number[], teacher: number[], label: number, T: number, alpha: number): number {
  const softmax = (z: number[], t: number) => {
    const max = Math.max(...z);
    const e = z.map((v) => Math.exp((v - max) / t));
    const sum = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / sum);
  };
  const p = softmax(teacher, T);
  const q = softmax(student, T);
  const kl = p.reduce((a, pi, i) => a + pi * Math.log(pi / q[i]!), 0);
  const ce = -Math.log(softmax(student, 1)[label]!);
  return alpha * T * T * kl + (1 - alpha) * ce;
}
```

```ts wrong | Leaves out the T squared
function loss(student: number[], teacher: number[], label: number, T: number, alpha: number): number {
  const softmax = (z: number[], t: number) => {
    const e = z.map((v) => Math.exp(v / t));
    const sum = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / sum);
  };
  const p = softmax(teacher, T);
  const q = softmax(student, T);
  const kl = p.reduce((a, pi, i) => a + pi * Math.log(pi / q[i]!), 0);
  const ce = -Math.log(softmax(student, 1)[label]!);
  return alpha * kl + (1 - alpha) * ce;
}
```

hint: Write `softmax(logits, t)` once and call it three times.
why: Softening shrinks the gradient of the soft term by about 1/T². Without the factor, raising the temperature quietly turns the teacher off.
