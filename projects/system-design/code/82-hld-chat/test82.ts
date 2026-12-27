import assert from 'node:assert/strict';
import { CHAT, PROTOCOLS, simulate } from './delivery.ts';
import type { DeliveryResult } from './delivery.ts';
import { RECEIPTS, receipts } from './receipts.ts';
import { MessageStore, WEEK } from './buckets.ts';

const pct = (x: number, d = 1) => (x * 100).toFixed(d) + '%';
const q = (a: number[], x: number) => { const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.floor(x * s.length))] as number; };
const share = (a: number[], s: number) => a.filter((x) => x <= s).length / a.length;

// 1. Three delivery protocols on the same group, the same hour and the same devices.
const devices = CHAT.devices.reduce((a, b) => a + b, 0);
console.log(`group of ${CHAT.devices.length} members on ${devices} devices, one hour, a message every ${CHAT.sendEvery} s from each member;`);
console.log(`devices online ${CHAT.onlineMean} s and offline ${CHAT.offlineMean} s on average; ${pct(CHAT.loss, 0)} of transmissions lost; clocks off by ${CHAT.clockSkew} s (standard deviation)`);
const results: DeliveryResult[] = PROTOCOLS.map((p) => simulate(CHAT, p));
for (const r of results) {
  console.log(`\n${r.protocol}: ${r.messages.toLocaleString('en-US')} messages, ${r.expected.toLocaleString('en-US')} deliveries due (each message to every other device)`);
  console.log(`  never shown ${r.missing.toLocaleString('en-US')} (${pct(r.missing / r.expected)}), extra copies ${r.duplicates} (${pct(r.duplicates / r.expected)}), neighbors in opposite order on two devices ${r.orderDisagreements}`);
  console.log(`  replies shown above the message they answer: ${r.repliesAboveShown} of ${r.replies.toLocaleString('en-US')}; if sorted by the writer's clock: ${r.repliesAboveByClock}`);
  console.log(`  both devices connected throughout: median ${q(r.latencies.online, 0.5).toFixed(3)} s, ${pct(share(r.latencies.online, 1))} within 1 s, 99th percentile ${q(r.latencies.online, 0.99).toFixed(2)} s`);
  console.log(`  all deliveries: median ${q(r.latencies.all, 0.5).toFixed(3)} s, 99th percentile ${q(r.latencies.all, 0.99).toFixed(1)} s; transmissions ${r.transmissions.toLocaleString('en-US')}`);
}
const [push, noIds, full] = results as [DeliveryResult, DeliveryResult, DeliveryResult];
assert.ok(push.missing > 0 && push.orderDisagreements > 0);
assert.equal(noIds.missing, 0);
assert.ok(noIds.duplicates > 0);
assert.equal(full.missing, 0);
assert.equal(full.duplicates, 0);
assert.equal(full.orderDisagreements, 0);
assert.equal(full.repliesAboveShown, 0);
assert.ok(full.repliesAboveByClock > 0);
{
  const better = simulate({ ...CHAT, loss: 0.005 }, 'stored, ids and sequence numbers');
  console.log(`\nthe same with ${pct(0.005)} of transmissions lost: never shown ${better.missing}, extra copies ${better.duplicates}; both connected: ${pct(share(better.latencies.online, 1))} within 1 s, 99th percentile ${q(better.latencies.online, 0.99).toFixed(2)} s`);
}

// 2. Receipts: one per message, or a watermark at most every few seconds.
console.log(`\nreceipts in a group of 100, per message and per member; phones connect every ${RECEIPTS.connectEvery / 60} min for ${RECEIPTS.connectedFor / 60} min on average, chat opened in ${pct(RECEIPTS.openShare, 0)} of connections`);
console.log('  messages a day   one per message   watermark   times fewer');
for (const a of [20, 50, 200, 1_000, 5_000, 20_000]) {
  const r = receipts(RECEIPTS, 100, a);
  console.log(`  ${a.toLocaleString('en-US').padStart(15)} ${r.perMessage.toFixed(3).padStart(17)} ${r.watermark.toFixed(3).padStart(11)} ${(r.perMessage / r.watermark).toFixed(1).padStart(13)}`);
  assert.ok(r.watermark < r.perMessage);
}

// 3. Stored by conversation and week, read by sequence number: the week index.
{
  const store = new MessageStore();
  const monday = 2_900 * WEEK; // the start of some week
  const day = 24 * 3600 * 1000;
  for (let i = 0; i < 5; i += 1) store.append('c_81', 4101 + i, monday + 6 * day + 23 * 3600_000 + i * 60_000, `late on Sunday ${i}`);
  for (let i = 0; i < 5; i += 1) store.append('c_81', 4106 + i, monday + WEEK + 3600_000 + i * 60_000, `Monday ${i}`);
  const seqs = (after: number, limit: number) => { store.partitionsRead = 0; return store.readAfter('c_81', after, limit).map((m) => m.seq); };
  console.log(`
messages 4101 to 4105 stored in one week and 4106 to 4110 in the next; index ${JSON.stringify(store.index('c_81').map((e) => e.first))}`);
  const a = seqs(4105, 100);
  console.log(`  after 4105: ${a[0]} to ${a.at(-1)}, ${store.partitionsRead} partition read`);
  assert.deepEqual(a, [4106, 4107, 4108, 4109, 4110]); assert.equal(store.partitionsRead, 1);
  const b = seqs(4103, 100);
  console.log(`  after 4103: ${b[0]} to ${b.at(-1)}, ${store.partitionsRead} partitions read (the read crosses the week)`);
  assert.deepEqual(b, [4104, 4105, 4106, 4107, 4108, 4109, 4110]); assert.equal(store.partitionsRead, 2);
  const c = seqs(4103, 2);
  assert.deepEqual(c, [4104, 4105]); assert.equal(store.partitionsRead, 1);
  // A new owner whose clock is two minutes behind, just after the week turned: the message stays in the newest week.
  store.append('c_81', 4111, monday + WEEK - 120_000, 'from a slow clock');
  assert.deepEqual(seqs(4109, 100), [4110, 4111]); assert.equal(store.index('c_81').length, 2);

  // A quiet conversation: messages in weeks 0, 3 and 4 only. Empty weeks have no entry and are never read.
  const quiet = new MessageStore();
  [[0, 1], [3, 2], [3, 3], [4, 4]].forEach(([w, seq]) => quiet.append('c_9', seq as number, monday + (w as number) * WEEK + day, 'x'));
  quiet.partitionsRead = 0;
  assert.deepEqual(quiet.readAfter('c_9', 1, 100).map((m) => m.seq), [2, 3, 4]);
  console.log(`  a quiet conversation with messages in weeks 0, 3 and 4: index ${quiet.index('c_9').length} entries, a read after message 1 reads ${quiet.partitionsRead} partitions`);
  assert.equal(quiet.partitionsRead, 2);

  // One message a day for a year: the index has one entry per week.
  const year = new MessageStore();
  for (let d = 0; d < 365; d += 1) year.append('c_1', d + 1, monday + d * day, 'x');
  console.log(`  one message a day for a year: ${year.index('c_1').length} index entries`);
  assert.equal(year.index('c_1').length, 53);
}
console.log('\nall checks passed');
