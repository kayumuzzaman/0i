---
title: Schedule a batch, keep the memory from running out, and quantise
minutes: 45
goal: Allocate KV-cache blocks on demand, compare static with continuous batching, find which phase is limited by memory and quantise weights in groups.
---
One GPU serves many requests of different lengths. Your scheduler decides who runs at each step and where their keys and values live. Both choices show up in the latency graph.

This is a step-by-step simulation with made-up request lengths and weights. No model or GPU is involved.

## code | blocks | Hand out blocks, take them back
see: batching

Write `pool(total, blockSize)` with three methods:

- `grow(id, tokens)`: the sequence `id` now holds `tokens` tokens in all. Give it just enough blocks. Return `false`, and change nothing, if there are not enough free blocks.
- `release(id)`: free its blocks.
- `table(id)`: its physical block numbers, in logical order.

A block number that a sequence already has never changes. Numbers run from 0 to `total - 1`, and no two sequences share one.

```ts setup
interface Pool { grow(id: string, tokens: number): boolean; release(id: string): void; table(id: string): number[] }
```

```ts starter
function pool(total: number, blockSize: number): Pool {
  return {
    grow: () => true,
    release: () => {},
    table: () => [],
  };
}
```

```ts tests
test('36 tokens need 3 blocks of 16', () => {
  const p = pool(8, 16);
  assert.equal(p.grow('a', 36), true);
  assert.equal(p.table('a').length, 3);
});
test('growing keeps the old blocks and adds only what is needed', () => {
  const p = pool(8, 16);
  p.grow('a', 16);
  p.grow('b', 16);
  const before = p.table('a');
  p.grow('a', 17);
  assert.deepEqual(p.table('a').slice(0, 1), before);
  assert.equal(new Set([...p.table('a'), ...p.table('b')]).size, 3, 'no block is shared');
});
test('a request that does not fit changes nothing', () => {
  const p = pool(3, 16);
  p.grow('a', 32);
  assert.equal(p.grow('b', 32), false);
  assert.deepEqual(p.table('b'), []);
  assert.equal(p.grow('b', 16), true);
});
test('released blocks are used again, wherever they are', () => {
  const p = pool(4, 16);
  p.grow('a', 16);
  p.grow('b', 16);
  p.grow('c', 32);
  p.release('a');
  p.release('c');
  assert.equal(p.grow('d', 48), true, 'three free blocks need not be next to each other');
  assert.ok(p.table('d').every((n) => n >= 0 && n < 4));
});
test('a released sequence holds nothing, and releasing it again frees nothing', () => {
  const p = pool(2, 16);
  p.grow('a', 32);
  p.release('a');
  p.release('a');
  assert.deepEqual(p.table('a'), []);
  assert.equal(p.grow('b', 32), true);
  assert.equal(p.grow('c', 16), false, 'two blocks exist, and both are taken');
});
test('a new sequence never lands on a block that is still in use', () => {
  const p = pool(4, 16);
  p.grow('a', 16);
  p.grow('b', 16);
  p.release('b');
  p.grow('c', 32);
  assert.equal(p.grow('d', 16), true);
  assert.equal(new Set([...p.table('a'), ...p.table('c'), ...p.table('d')]).size, 4, 'two sequences share a block');
});
```

```ts solution
function pool(total: number, blockSize: number): Pool {
  const free = Array.from({ length: total }, (_, i) => i);
  const held = new Map<string, number[]>();
  return {
    grow(id, tokens) {
      const mine = held.get(id) ?? [];
      const need = Math.ceil(tokens / blockSize) - mine.length;
      if (need > free.length) return false;
      if (need > 0) held.set(id, [...mine, ...free.splice(0, need)]);
      return true;
    },
    release(id) {
      free.push(...(held.get(id) ?? []));
      held.delete(id);
    },
    table: (id) => [...(held.get(id) ?? [])],
  };
}
```

```ts wrong | Allocates a fresh set of blocks on every growth and never returns the old one
function pool(total: number, blockSize: number): Pool {
  const free = Array.from({ length: total }, (_, i) => i);
  const held = new Map<string, number[]>();
  return {
    grow(id, tokens) {
      const need = Math.ceil(tokens / blockSize);
      if (need > free.length) return false;
      held.set(id, free.splice(0, need));
      return true;
    },
    release(id) {
      free.push(...(held.get(id) ?? []));
      held.delete(id);
    },
    table: (id) => [...(held.get(id) ?? [])],
  };
}
```

```ts wrong | Counts upwards and wraps round, without looking at what is in use
function pool(total: number, blockSize: number): Pool {
  let next = 0;
  const held = new Map<string, number[]>();
  return {
    grow(id, tokens) {
      const mine = [...(held.get(id) ?? [])];
      const need = Math.ceil(tokens / blockSize) - mine.length;
      if (need > total - [...held.values()].flat().length) return false;
      for (let i = 0; i < need; i++) mine.push(next++ % total);
      held.set(id, mine);
      return true;
    },
    release(id) {
      held.delete(id);
    },
    table: (id) => [...(held.get(id) ?? [])],
  };
}
```

hint: Keep a list of free block numbers and a map from sequence to its blocks.
why: Because any free block will do, there is no external fragmentation, and the only waste is the empty end of each last block.

## code | batch | Let newcomers join
see: batching

Each request needs a number of decode steps. A batch holds at most `slots` requests, and one step advances every request in it by one token. Write `continuous(lengths, slots)`: return the step number (from 1) at which each request finishes. Requests are admitted in order, **as soon as a slot is free**.

```ts setup
function staticBatch(lengths: number[], slots: number): number[] {
  const done: number[] = [];
  let start = 0;
  for (let i = 0; i < lengths.length; i += slots) {
    const group = lengths.slice(i, i + slots);
    for (const n of group) done.push(start + n);
    start += Math.max(...group);
  }
  return done;
}
```

```ts starter
function continuous(lengths: number[], slots: number): number[] {
  return staticBatch(lengths, slots);
}
```

```ts tests
test('a short request behind a long one does not wait for it', () => {
  assert.deepEqual(continuous([10, 2, 2, 2], 2), [10, 2, 4, 6]);
});
test('with one slot it is a queue', () => {
  assert.deepEqual(continuous([3, 1, 2], 1), [3, 4, 6]);
});
test('several slots can free at once', () => {
  assert.deepEqual(continuous([2, 2, 5, 1, 1], 2), [2, 2, 7, 3, 4]);
});
```

```ts solution
function continuous(lengths: number[], slots: number): number[] {
  const freeAt = Array<number>(slots).fill(0);
  return lengths.map((n) => {
    const slot = freeAt.indexOf(Math.min(...freeAt));
    freeAt[slot] = freeAt[slot]! + n;
    return freeAt[slot]!;
  });
}
```

```ts wrong | Gives slots out in turn, whether or not they are free
function continuous(lengths: number[], slots: number): number[] {
  const freeAt = Array<number>(slots).fill(0);
  return lengths.map((n, i) => (freeAt[i % slots] = freeAt[i % slots]! + n));
}
```

hint: Track for each slot the step at which it becomes free. The next request takes the earliest one.
why: In the first test static batching finishes the last request at step 12, continuous batching at step 6, with the same hardware.

## number | roofline | Which side of the roof is decoding on?
see: phases
An 8 billion parameter model in FP16 (2 bytes each) decodes one sequence. Each new token reads all the weights once and costs 2 floating-point operations per parameter. A GPU delivers 990 TFLOPS and 3.35 TB/s of memory bandwidth.

field: Arithmetic intensity of decoding, one sequence || 1 || 0 || FLOP/byte
field: The GPU's knee point (peak FLOPS divided by bandwidth) || 295.5 || 1% || FLOP/byte
field: Most tokens per second this one sequence can reach from memory bandwidth alone || 209 || 1% || tokens/s
hint: Bytes per token are 16 billion. Divide the bandwidth by that.
why: At 1 against about 295, the arithmetic units wait for memory. Batching shares each read of the weights among many sequences, which is why it raises throughput so much.

## code | quantise | Give each group its own scale
see: quantisation

Write `quantise(weights, bits, group)`: split `weights` into consecutive groups of `group` numbers (the last may be shorter). For each group, the scale is its largest absolute value divided by `qmax = 2^(bits-1) - 1` (127 for 8 bits, 7 for 4). Store each weight as the nearest whole number to `w / scale`, kept between `-qmax` and `qmax`, and return the de-quantised values `q * scale`, in order. A group of zeros stays zeros.

```ts setup
const W = [0.02, -0.01, 0.015, -0.02, 1.4, 0.01, -0.015, 0.005];
const err = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]!), 0) / a.length;
```

```ts starter
function quantise(weights: number[], bits: number, group: number): number[] {
  return weights.map((w) => Math.round(w * 100) / 100);
}
```

```ts tests
test('8 bits with small groups barely moves the weights', () => {
  const q = quantise(W, 8, 2);
  assert.equal(q.length, W.length);
  assert.ok(err(W, q) < 1e-3, `mean error ${err(W, q)}`);
});
test('4 bits with one scale lets the large weight wipe out the small ones', () => {
  const q = quantise(W, 4, W.length);
  assert.close(q[4]!, 1.4, 1e-9, 'the largest weight maps to qmax exactly');
  assert.deepEqual(q.filter((v, i) => i !== 4), [0, 0, 0, 0, 0, 0, 0]);
});
test('smaller groups keep the small weights alive at 4 bits', () => {
  const q = quantise(W, 4, 4);
  assert.ok(q.slice(0, 4).every((v) => v !== 0), 'the first group has no large weight');
  assert.ok(err(W, q) < err(W, quantise(W, 4, W.length)));
});
test('4 bits uses the signed steps from -7 to 7 of the group scale', () => {
  const q = quantise([1, 0.6, 0.3, -0.75], 4, 4);
  [1, 4 / 7, 2 / 7, -5 / 7].forEach((want, i) => assert.close(q[i]!, want, 1e-9, `weight ${i}`));
});
test('a group of zeros stays zeros, and a short last group is fine', () => {
  assert.deepEqual(quantise([0, 0, 0, 0.5, -0.25], 8, 3), quantise([0, 0, 0], 8, 3).concat(quantise([0.5, -0.25], 8, 3)));
  assert.deepEqual(quantise([0, 0, 0], 8, 3), [0, 0, 0]);
});
```

```ts solution
function quantise(weights: number[], bits: number, group: number): number[] {
  const qmax = 2 ** (bits - 1) - 1;
  const out: number[] = [];
  for (let start = 0; start < weights.length; start += group) {
    const chunk = weights.slice(start, start + group);
    const scale = Math.max(...chunk.map(Math.abs)) / qmax;
    for (const w of chunk) {
      out.push(scale === 0 ? 0 : Math.max(-qmax, Math.min(qmax, Math.round(w / scale))) * scale);
    }
  }
  return out;
}
```

```ts wrong | Uses one scale for the whole list, whatever the group size
function quantise(weights: number[], bits: number, group: number): number[] {
  const qmax = 2 ** (bits - 1) - 1;
  const scale = Math.max(...weights.map(Math.abs)) / qmax;
  return weights.map((w) => (scale === 0 ? 0 : Math.round(w / scale) * scale));
}
```

```ts wrong | Uses the unsigned range, 2^bits - 1, so the step is half what the signed format can hold
function quantise(weights: number[], bits: number, group: number): number[] {
  const qmax = 2 ** bits - 1;
  const out: number[] = [];
  for (let start = 0; start < weights.length; start += group) {
    const chunk = weights.slice(start, start + group);
    const scale = Math.max(...chunk.map(Math.abs)) / qmax;
    for (const w of chunk) out.push(scale === 0 ? 0 : Math.round(w / scale) * scale);
  }
  return out;
}
```

hint: Work group by group: find the group's largest absolute value, divide it by qmax, and use that one scale for every weight in the group.
why: The step is set by the group's largest weight, so one large weight costs precision only inside its own group. That is why 4-bit formats keep a scale per 32 or 64 weights.
