---
title: Build a polite crawler's two filters and its queue
minutes: 40
goal: Write a frontier that keeps many sites busy without hurting any, one spelling for each URL and the robots failure rules, and work out how many sites must be in progress at once.
---
Your crawler is polite and painfully slow: one queue, one site after another. Make it fast without sending a site more than one request every few seconds, then stop it from fetching the same things over and over.

## code | frontier | A queue per host
see: frontier

Write `Frontier` with a pause of `delay` seconds between requests to one host.

- `add(url, host)` queues a URL.
- `next(now)` returns a URL whose host may be fetched at `now`, or `null` if there is none. A host that has a request in progress may not be fetched. URLs of one host come out in the order added.
- `done(host, end)` says the request to `host` finished at `end`. The host may be asked again at `end + delay`.

```ts starter
class Frontier {
  private queue: { url: string; host: string }[] = [];
  private delay: number;
  constructor(delay: number) {
    this.delay = delay;
  }

  add(url: string, host: string): void {
    this.queue.push({ url, host });
  }

  next(now: number): string | null {
    return this.queue.shift()?.url ?? null;
  }

  done(host: string, end: number): void {}
}
```

```ts tests
const make = () => {
  const f = new Frontier(2);
  for (const u of ['news/1', 'news/2', 'news/3', 'blog/1', 'shop/1']) f.add(u, u.split('/')[0]);
  return f;
};
test('different hosts are fetched at the same time', () => {
  const f = make();
  assert.deepEqual([f.next(0), f.next(0), f.next(0)].sort(), ['blog/1', 'news/1', 'shop/1']);
  assert.equal(f.next(0), null, 'news has a request in progress');
});
test('a host rests for 2 seconds after a fetch ends', () => {
  const f = make();
  f.next(0); f.next(0); f.next(0);
  f.done('news', 0.5);
  assert.equal(f.next(2.4), null);
  assert.equal(f.next(2.5), 'news/2');
});
test('the pause is remembered for URLs added later', () => {
  const f = new Frontier(2);
  f.add('a/1', 'a'); f.next(0); f.done('a', 1);
  f.add('a/2', 'a');
  assert.equal(f.next(1.5), null);
  assert.equal(f.next(3), 'a/2');
});
```

```ts solution
class Frontier {
  private queues = new Map<string, string[]>();
  private readyAt = new Map<string, number>();
  private delay: number;
  constructor(delay: number) {
    this.delay = delay;
  }

  add(url: string, host: string): void {
    const queue = this.queues.get(host) ?? [];
    queue.push(url);
    this.queues.set(host, queue);
  }

  next(now: number): string | null {
    for (const [host, queue] of this.queues) {
      if (queue.length > 0 && (this.readyAt.get(host) ?? 0) <= now) {
        this.readyAt.set(host, Infinity);
        return queue.shift() ?? null;
      }
    }
    return null;
  }

  done(host: string, end: number): void {
    this.readyAt.set(host, end + this.delay);
  }
}
```

```ts wrong | Counts the pause from the start of a request, and allows two at once
class Frontier {
  private queues = new Map<string, string[]>();
  private readyAt = new Map<string, number>();
  private delay: number;
  constructor(delay: number) {
    this.delay = delay;
  }
  add(url: string, host: string): void { this.queues.set(host, [...(this.queues.get(host) ?? []), url]); }
  next(now: number): string | null {
    for (const [host, queue] of this.queues) {
      if (queue.length > 0 && (this.readyAt.get(host) ?? 0) <= now) { this.readyAt.set(host, now + this.delay); return queue.shift() ?? null; }
    }
    return null;
  }
  done(host: string, end: number): void {}
}
```

```ts wrong | Waits for the head of one queue
class Frontier {
  private queue: { url: string; host: string }[] = [];
  private readyAt = new Map<string, number>();
  private delay: number;
  constructor(delay: number) {
    this.delay = delay;
  }
  add(url: string, host: string): void { this.queue.push({ url, host }); }
  next(now: number): string | null {
    const head = this.queue[0];
    if (!head || (this.readyAt.get(head.host) ?? 0) > now) return null;
    this.readyAt.set(head.host, Infinity); this.queue.shift(); return head.url;
  }
  done(host: string, end: number): void { this.readyAt.set(host, end + this.delay); }
}
```

hint: Keep one queue per host and, separately, the time each host may next be asked.
hint: While a request is in progress, that time is not yet known. `Infinity` says "not now".
why: A slow or resting host delays only its own URLs. A real frontier keeps the hosts in a heap ordered by ready time, so that finding one does not mean looking at all of them.

## code | normalize | One page, one spelling
see: dedup

Write `normalize(raw)`: return `null` for anything that is not a valid `http:` or `https:` URL. Otherwise drop the fragment and the tracking parameters (`utm_…`, `fbclid`, `gclid`, `sessionid`), sort the other parameters by name, and return the URL as a string.

```ts starter
function normalize(raw: string): string | null {
  return raw;
}
```

```ts tests
test('spellings of one page become one', () => {
  assert.equal(normalize('HTTPS://News.Example:443/p/7#top'), normalize('https://news.example/p/7'));
});
test('tracking and session parameters are dropped', () => {
  assert.equal(normalize('https://a.example/p?utm_source=x&id=7&sessionid=9f&fbclid=1'), 'https://a.example/p?id=7');
});
test('the order of parameters does not matter', () => {
  assert.equal(normalize('https://a.example/s?b=2&a=1'), normalize('https://a.example/s?a=1&b=2'));
});
test('parameters that choose the page are kept, and so is the case of the path', () => {
  assert.notEqual(normalize('https://a.example/p?id=7'), normalize('https://a.example/p?id=8'));
  assert.notEqual(normalize('https://a.example/A'), normalize('https://a.example/a'));
  assert.equal(normalize('https://a.example/p?utmost=3'), 'https://a.example/p?utmost=3', 'only names that begin with utm_ are tracking');
});
test('mail links and junk are refused', () => {
  assert.equal(normalize('mailto:ana@a.example'), null);
  assert.equal(normalize('not a url'), null);
});
test('http is allowed as well as https, and other schemes are not', () => {
  assert.equal(normalize('http://a.example/p#x'), 'http://a.example/p');
  assert.equal(normalize('ftp://a.example/p'), null);
});
```

```ts solution
function normalize(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  const kept = [...u.searchParams].filter(([k]) => !/^(utm_.+|fbclid|gclid|sessionid)$/i.test(k));
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  u.search = new URLSearchParams(kept).toString();
  return u.toString();
}
```

```ts wrong | Lowercases the whole URL, which merges different pages
function normalize(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.toLowerCase()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  const kept = [...u.searchParams].filter(([k]) => !/^(utm_.+|fbclid|gclid|sessionid)$/.test(k));
  kept.sort(([a], [b]) => (a < b ? -1 : 1));
  u.search = new URLSearchParams(kept).toString();
  return u.toString();
}
```

hint: `new URL(raw)` already lower-cases the scheme and host and drops a default port.
why: In the chapter's simulated web, skipping this step wasted 18.3% of all fetches on pages already fetched.

## code | robots | Read the failure rules the right way round
see: traps

Write `mayFetch(status, disallowed, path)`. `status` is the HTTP status of `/robots.txt`, or `null` if the server did not answer. `disallowed` lists the path prefixes the file forbids (only meaningful for a 2xx).

- 2xx: forbidden only if the path starts with a disallowed prefix.
- 4xx: there are no rules, so everything is allowed.
- 5xx or no answer: nothing is allowed.

```ts starter
function mayFetch(status: number | null, disallowed: string[], path: string): boolean {
  return status !== 200 || !disallowed.some((p) => path.startsWith(p));
}
```

```ts tests
test('rules in the file are obeyed', () => {
  assert.equal(mayFetch(200, ['/private'], '/private/a'), false);
  assert.equal(mayFetch(200, ['/private'], '/p/7'), true);
  assert.equal(mayFetch(200, ['/private'], '/docs/private'), true, 'the rule is about where a path starts');
  assert.equal(mayFetch(203, ['/private'], '/private/a'), false, 'every 2xx carries the rules, not only 200');
});
test('a missing file allows everything', () => {
  assert.equal(mayFetch(404, [], '/private/a'), true);
  assert.equal(mayFetch(410, ['/private'], '/private/a'), true, 'every 4xx, not only 404');
});
test('a failing server forbids everything', () => {
  assert.equal(mayFetch(503, [], '/p/7'), false);
  assert.equal(mayFetch(null, [], '/p/7'), false);
});
test('with a 4xx, a list from an earlier visit does not count', () => {
  assert.equal(mayFetch(404, ['/private'], '/private/a'), true);
});
```

```ts solution
function mayFetch(status: number | null, disallowed: string[], path: string): boolean {
  if (status === null || status >= 500) return false;
  if (status >= 400) return true;
  return !disallowed.some((p) => path.startsWith(p));
}
```

```ts wrong | Treats any failure to read the file as permission
function mayFetch(status: number | null, disallowed: string[], path: string): boolean {
  if (status === null || status >= 400) return true;
  return !disallowed.some((p) => path.startsWith(p));
}
```

```ts wrong | Knows only the statuses 200 and 404
function mayFetch(status: number | null, disallowed: string[], path: string): boolean {
  if (status === 404) return true;
  if (status !== 200) return false;
  return !disallowed.some((p) => path.startsWith(p));
}
```

hint: Sort the status into four cases: no answer, 5xx, 4xx and everything else.
why: "I could not read the rules" is not "there are no rules". RFC 9309 makes an unreachable file a complete disallow, at least for a while.

## number | sites | How many sites must be in progress
see: estimates

You raise the target to **3 billion pages in 30 days**. A fetch now takes 2 seconds, and the pause between requests to a site is still 2 seconds after the fetch ends.

field: Pages a second || 1157 || 2% || pages/s
field: Fetches in flight || 2314 || 2% || fetches
field: Sites in progress, at least || 4630 || 2% || sites

hint: Little's law: fetches in flight is the rate times the duration of one.
hint: Each site can give one page every 4 seconds.
why: Slower servers raise both numbers. The number of sites that must be ready at once, not the bandwidth, is what shapes the frontier.
