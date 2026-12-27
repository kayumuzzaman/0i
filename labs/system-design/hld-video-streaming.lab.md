---
title: Fix a playlist, write a player, order the encoders
minutes: 40
goal: Repair a media playlist, choose rungs so that a viewer on a poor line never freezes, publish a video early and keep signed URLs cacheable.
---
A talk has been uploaded to your platform. The first playlist your encoder wrote will not play properly, your player freezes on the train, and the creator asks why the video is not public yet. Fix all of it.

## text | playlist | Repair the media playlist
see: api

The 720p rung of this video has three segments, `0.m4s`, `1.m4s` and `2.m4s`, lasting 6.006, 6.006 and 4.2 seconds, and an initialization file `init.mp4`. The video is finished. Fix the playlist.

```text starter
#EXT-X-VERSION:7
#EXTM3U
#EXT-X-TARGETDURATION:4
#EXT-X-PLAYLIST-TYPE:VOD
#EXTINF:6.006,
0.m4s
1.m4s
#EXTINF:6,
2.m4s
```

```ts tests
const lines = answer.split('\n').map((l) => l.trim()).filter(Boolean);
const tag = (name: string) => lines.find((l) => l.startsWith(name));
test('the file starts with #EXTM3U', () => {
  assert.equal(lines[0], '#EXTM3U');
});
test('the target duration covers the longest segment', () => {
  const target = Number(tag('#EXT-X-TARGETDURATION:')?.split(':')[1]);
  assert.ok(target === 6 || target === 7, 'whole seconds, no less than the longest segment rounded, and close to it');
});
test('the version is one that allows an initialization file', () => {
  assert.ok(Number(tag('#EXT-X-VERSION:')?.split(':')[1]) >= 6, 'without a version line, or with a low one, a player may refuse #EXT-X-MAP');
});
test('the initialization file is named before the segments', () => {
  const map = lines.findIndex((l) => l.startsWith('#EXT-X-MAP:') && l.includes('URI="init.mp4"'));
  assert.ok(map > 0 && map < lines.indexOf('0.m4s'), '#EXT-X-MAP with URI="init.mp4"');
});
test('every segment has its own duration on the line before it', () => {
  const found = ['0.m4s', '1.m4s', '2.m4s'].map((name) => {
    const i = lines.indexOf(name);
    return i > 0 && lines[i - 1].startsWith('#EXTINF:') ? parseFloat(lines[i - 1].slice(8)) : null;
  });
  assert.deepEqual(found, [6.006, 6.006, 4.2]);
});
test('a finished video says that no more segments are coming', () => {
  assert.equal(lines[lines.length - 1], '#EXT-X-ENDLIST');
});
```

```text solution
#EXTM3U
#EXT-X-VERSION:7
#EXT-X-TARGETDURATION:6
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6.006,
0.m4s
#EXTINF:6.006,
1.m4s
#EXTINF:4.2,
2.m4s
#EXT-X-ENDLIST
```

```text wrong | Leaves out ENDLIST, so players treat the video as live and keep reloading
#EXTM3U
#EXT-X-VERSION:7
#EXT-X-TARGETDURATION:6
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6.006,
0.m4s
#EXTINF:6.006,
1.m4s
#EXTINF:4.2,
2.m4s
```

hint: `#EXTINF:<seconds>,` belongs to the one line after it.
hint: The target duration is a whole number: each segment's duration, rounded, must not exceed it.
why: The playlist is all a player knows about the video. Its durations are also how seeking finds the right segment without downloading any.

## code | player | Write a player that does not freeze
see: abr

`play` in the setup plays 60 segments of 6 seconds over a bandwidth trace. Before each segment it calls your `choose(buffer, estimate, last)`: the seconds of video buffered, the measured bandwidth of the last segment in kbit/s (0 before the first), and the rung fetched last (-1 before the first). Return the index of a rung in `LADDER`.

Do better than "the highest rung under the estimate": on both traces, freeze for no more than 1 second in total and average at least the bitrate the test names.

```ts setup
const LADDER = [145, 365, 730, 1100, 2000, 3000, 4500, 6000, 7800];
type Choose = (buffer: number, estimate: number, last: number) => number;
// bandwidth(t): kbit/s available at second t.
function play(choose: Choose, bandwidth: (t: number) => number) {
  let t = 0, buffer = 0, estimate = 0, last = -1, frozen = 0, total = 0;
  for (let segment = 0; segment < 60; segment += 1) {
    const rung = choose(buffer, estimate, last);
    let bits = LADDER[rung] * 6;
    let took = 0;
    while (bits > 0) {                         // download, a tenth of a second at a time
      bits -= bandwidth(t + took) * 0.1;
      took += 0.1;
    }
    if (segment > 0) frozen += Math.max(0, took - buffer);
    buffer = Math.min(60, Math.max(0, buffer - took) + 6);
    t += took;
    estimate = (LADDER[rung] * 6) / took;
    last = rung;
    total += LADDER[rung];
  }
  return { frozen, bitrate: total / 60 };
}
const steady = () => 8000;
const train = (t: number) => (t % 60 < 40 ? 5000 : 300);   // 20 seconds of tunnel each minute
```

```ts starter
function choose(buffer: number, estimate: number, last: number): number {
  let rung = 0;
  for (let i = 0; i < LADDER.length; i += 1) if (LADDER[i] <= estimate) rung = i;
  return rung;
}
```

```ts tests
test('on a steady 8 Mbit/s line it averages at least 6,000 kbit/s', () => {
  const r = play(choose, steady);
  assert.ok(r.frozen <= 1, `frozen for ${r.frozen.toFixed(1)} s`);
  assert.ok(r.bitrate >= 6000, `average ${Math.round(r.bitrate)} kbit/s`);
});
test('on the train it freezes for at most 1 second', () => {
  const r = play(choose, train);
  assert.ok(r.frozen <= 1, `frozen for ${r.frozen.toFixed(1)} s`);
});
test('on the train it still averages at least 1,800 kbit/s', () => {
  const r = play(choose, train);
  assert.ok(r.bitrate >= 1800, `average ${Math.round(r.bitrate)} kbit/s`);
});
```

```ts solution
function choose(buffer: number, estimate: number, last: number): number {
  // Buffer-based: the lowest rung up to 12 s, the highest from 48 s, a straight line between.
  const share = Math.min(1, Math.max(0, (buffer - 12) / 36));
  const target = 145 + share * (7800 - 145);
  let rung = 0;
  for (let i = 0; i < LADDER.length; i += 1) if (LADDER[i] <= target) rung = i;
  return rung;
}
```

```ts wrong | Plays it safe with one low rung for everyone
function choose(buffer: number, estimate: number, last: number): number {
  return 2;
}
```

```ts wrong | Trusts a cautious estimate and ignores the buffer
function choose(buffer: number, estimate: number, last: number): number {
  let rung = 0;
  for (let i = 0; i < LADDER.length; i += 1) if (LADDER[i] <= estimate * 0.8) rung = i;
  return rung;
}
```

hint: The buffer already tells you how your choices are going: it grows when the rung is below the bandwidth.
hint: Fetch the bottom rung while the buffer is small, and map a larger buffer to a higher rung.
why: A full buffer is the margin that lets you ask for more than a cautious estimate would, and an empty one is the warning that arrives before any estimate notices the tunnel.

## code | publish | Make the video public early
see: transcoding

A video is cut into 20 chunks, and each chunk is encoded at 9 rungs (0 is the smallest): 180 jobs on 32 workers. A worker that becomes free takes the next job in your order. The video can go public when rungs 0, 1 and 2 are complete.

Write `order(jobs)`. Public must come within 2 minutes, and everything must still be finished within 3.5 minutes.

```ts setup
type Job = { chunk: number; rung: number; seconds: number };
const COST = [2, 3, 6, 9, 16, 28, 40, 75, 96];   // seconds to encode one chunk at each rung
const JOBS: Job[] = COST.flatMap((seconds, rung) => Array.from({ length: 20 }, (_, chunk) => ({ chunk, rung, seconds })));
function run(queue: Job[], workers = 32) {
  const free = Array.from({ length: workers }, () => 0);
  let publicAt = 0, done = 0;
  for (const job of queue) {
    const w = free.indexOf(Math.min(...free));
    free[w] += job.seconds;
    if (job.rung <= 2) publicAt = Math.max(publicAt, free[w]);
    done = Math.max(done, free[w]);
  }
  return { publicAt, done };
}
```

```ts starter
function order(jobs: Job[]): Job[] {
  // Largest first: a good way to finish early.
  return [...jobs].sort((a, b) => b.seconds - a.seconds);
}
```

```ts tests
test('every job is encoded exactly once', () => {
  const queue = order([...JOBS]);
  assert.equal(queue.length, 180);
  assert.equal(new Set(queue.map((j) => `${j.chunk}/${j.rung}`)).size, 180);
});
test('three rungs are ready within 2 minutes', () => {
  const { publicAt } = run(order([...JOBS]));
  assert.ok(publicAt <= 120, `public after ${publicAt} s`);
});
test('all nine rungs are ready within 3.5 minutes', () => {
  const { done } = run(order([...JOBS]));
  assert.ok(done <= 210, `finished after ${done} s: long jobs that start last leave the other workers idle at the end`);
});
```

```ts solution
function order(jobs: Job[]): Job[] {
  const early = (j: Job) => (j.rung <= 2 ? 0 : 1);
  return [...jobs].sort((a, b) => early(a) - early(b) || b.seconds - a.seconds);
}
```

```ts wrong | Encodes one chunk at every rung before starting the next chunk
function order(jobs: Job[]): Job[] {
  return [...jobs].sort((a, b) => a.chunk - b.chunk || a.rung - b.rung);
}
```

```ts wrong | Takes the smallest jobs first and leaves the longest for the end
function order(jobs: Job[]): Job[] {
  return [...jobs].sort((a, b) => a.seconds - b.seconds);
}
```

hint: Two sort keys: first whether the rung is needed to go public, then the size of the job.
why: The same work in a different order changes when the creator sees the video. Largest first within each group still keeps the long jobs from being left until the end.

## code | cache-key | Keep signed URLs cacheable
see: delivery

Every viewer gets their own signed segment URL, such as `https://cdn.example/v/v_81/720p_3000/12.m4s?exp=1760400000&sig=abc`. Write `handle(url, now)` for the edge: return `null` (refuse) if `valid(url)` is false or `exp` is not after `now`, and otherwise the key under which to cache the segment.

There is no starter code: write it from the rules above. The checks call `handle`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
// Stands in for checking the signature.
const valid = (url: URL) => url.searchParams.get('sig') === `ok-${url.pathname}-${url.searchParams.get('exp')}`;
```

```ts starter
// There is no starter code. Write handle(url: string, now: number): string | null.
```

```ts tests
const signed = (path: string, exp: number) => `https://cdn.example${path}?exp=${exp}&sig=${encodeURIComponent(`ok-${path}-${exp}`)}`;
test('two viewers of one segment share a cache entry', () => {
  const a = handle(signed('/v/v_81/720p_3000/12.m4s', 2000), 1000);
  const b = handle(signed('/v/v_81/720p_3000/12.m4s', 3000), 1000);
  assert.ok(a !== null && a === b, `two keys: ${a} and ${b}`);
});
test('different segments and rungs never share one', () => {
  const keys = ['/v/v_81/720p_3000/12.m4s', '/v/v_81/720p_3000/13.m4s', '/v/v_81/1080p_7800/12.m4s', '/v/v_82/720p_3000/12.m4s']
    .map((p) => handle(signed(p, 2000), 1000));
  assert.equal(new Set(keys).size, 4);
});
test('an expired or forged URL is refused, even if the segment is cached', () => {
  assert.equal(handle(signed('/v/v_81/720p_3000/12.m4s', 2000), 2000), null, 'expired');
  assert.equal(handle('https://cdn.example/v/v_81/720p_3000/12.m4s?exp=9999&sig=guess', 1000), null, 'forged');
});
```

```ts solution
function handle(url: string, now: number): string | null {
  const u = new URL(url);
  if (!valid(u) || Number(u.searchParams.get('exp')) <= now) return null;
  return u.pathname;
}
```

```ts wrong | Lets the signature into the cache key
function handle(url: string, now: number): string | null {
  const u = new URL(url);
  if (!valid(u) || Number(u.searchParams.get('exp')) <= now) return null;
  return u.pathname + u.search;
}
```

```ts wrong | Caches under the whole URL, signature and all
function handle(url: string, now: number): string | null {
  return url;
}
```

hint: Check first, then build the key from the parts that decide which bytes come back.
why: With the signature in the key, every viewer's request is a new object, the hit ratio falls to almost nothing and the origin takes all 33 Tbit/s.
