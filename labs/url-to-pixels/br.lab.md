---
title: Decide where Enter leads
minutes: 50
goal: Write the four decisions that an address bar makes before one packet leaves the machine, and stop the two attacks that aim at them.
---
You pressed Enter on some text. The browser has to turn it into an address, tell an address from a search, rewrite foreign letters, and decide whether plain HTTP is allowed at all. A mistake in any of them sends the reader to the wrong place, and two of them are attacked on purpose.

## code | complete | Fill in what was not typed
see: s05

You typed only a name. Write `complete(typed)`, which returns the four parts the browser needs: `{ scheme, host, port, path }`.

- Without a scheme, the browser tries `https` first. The one exception here is `localhost`: a program on your own machine rarely has a certificate, so it gets `http`.
- Without a port, `https` means 443 and `http` means 80.
- Without a path, ask for `/`. A query such as `?q=1` belongs to `path`. The part after `#` stays in the browser and is left out.
- The host comes back in lower case.

The text is always a host with optional parts around it, such as `google.com`, `localhost:3000/shop` or `http://example.com/a?b=1#c`.

```ts setup
interface Address { scheme: 'http' | 'https'; host: string; port: number; path: string }
```

```ts starter
function complete(typed: string): Address {
  return { scheme: 'https', host: typed, port: 443, path: '/' };
}
```

```ts tests
test('google.com gets a scheme, a port and a path', () => {
  assert.deepEqual(complete('google.com'), { scheme: 'https', host: 'google.com', port: 443, path: '/' });
});
test('a typed scheme is respected, and it decides the port', () => {
  assert.deepEqual(complete('http://example.com/a'), { scheme: 'http', host: 'example.com', port: 80, path: '/a' });
});
test('localhost:3000 is a host and a port, not a scheme', () => {
  assert.deepEqual(complete('localhost:3000/shop'), { scheme: 'http', host: 'localhost', port: 3000, path: '/shop' });
});
test('a public name that starts with localhost gets no exception', () => {
  assert.equal(complete('localhost.example.com').scheme, 'https');
});
test('the query is sent, the fragment is not', () => {
  assert.equal(complete('example.com/a?b=1#c').path, '/a?b=1');
  assert.equal(complete('example.com?b=1').path, '/?b=1', 'a query without a path still needs the slash');
});
test('the host is lower case, the path keeps its letters', () => {
  assert.deepEqual(complete('HTTPS://Google.COM/Maps'), { scheme: 'https', host: 'google.com', port: 443, path: '/Maps' });
});
```

```ts solution
function complete(typed: string): Address {
  const guess = /^localhost(?![\w.-])/i.test(typed) ? 'http' : 'https';
  const url = new URL(/^https?:\/\//i.test(typed) ? typed : `${guess}://${typed}`);
  const scheme = url.protocol === 'http:' ? 'http' : 'https';
  return {
    scheme,
    host: url.hostname,
    port: url.port ? Number(url.port) : scheme === 'http' ? 80 : 443,
    path: url.pathname + url.search,
  };
}
```

```ts wrong | Hands the raw text to new URL, which reads localhost as a scheme
function complete(typed: string): Address {
  let url: URL;
  try { url = new URL(typed); } catch { url = new URL(`${typed.startsWith('localhost') ? 'http' : 'https'}://${typed}`); }
  const scheme = url.protocol === 'http:' ? 'http' : 'https';
  return { scheme, host: url.hostname, port: Number(url.port) || (scheme === 'http' ? 80 : 443), path: url.pathname + url.search };
}
```

```ts wrong | Always uses port 443, even for http
function complete(typed: string): Address {
  const guess = typed.startsWith('localhost') ? 'http' : 'https';
  const url = new URL(/^https?:\/\//i.test(typed) ? typed : `${guess}://${typed}`);
  return { scheme: url.protocol === 'http:' ? 'http' : 'https', host: url.hostname, port: Number(url.port) || 443, path: url.pathname + url.search };
}
```

hint: The browser's own `URL` class does the hard part, once the text has a scheme. Add `https://` first if it is missing.
hint: Test for `http://` or `https://` at the start. A colon alone proves nothing: `localhost:3000` has one too.
hint: `url.port` is an empty string when the port is the usual one for the scheme.
why: The fragment never leaves your machine, so a server cannot see it. The port decides which program on the server answers, and a wrong guess ends in "connection refused".

## code | destination | Address or search?
see: s06

Write `destination(typed)`. It returns the URL that the browser opens. Trim spaces around the text first. The text is an address when one of these is true:

- it starts with `http://` or `https://`
- it contains no space, and its host (the part before the first `/`, `?`, `#` or `:`) is `localhost`, four numbers from 0 to 255 with dots between them, or a name whose last part is in `TOP_LEVEL`, with a dot and at least one more part before it

An address without a scheme gets `https://` in front, or `http://` for `localhost` and for the four numbers, and is otherwise left as typed. Everything else goes to the search engine at `https://search.example/find`, with the text in `q` and with `from=addressbar`, so that the search engine knows where the query came from.

```ts setup
const TOP_LEVEL = new Set(['com', 'org', 'net', 'dev', 'de', 'bd', 'example']);
```

```ts starter
function destination(typed: string): string {
  if (typed.includes('.')) return `https://${typed}`;
  return `https://search.example/find?q=${typed}&from=addressbar`;
}
```

```ts tests
const searched = (typed: string) => {
  const url = new URL(destination(typed));
  return url.host === 'search.example' && url.searchParams.get('from') === 'addressbar' ? url.searchParams.get('q') : `(opened ${url.href})`;
};
const opened = (typed: string) => new URL(destination(typed)).href;
test('google.com is an address', () => { assert.equal(opened(' google.com '), 'https://google.com/'); });
test('words are a search', () => {
  assert.equal(searched('weather'), 'weather');
  assert.equal(searched('gold price today'), 'gold price today');
});
test('a dot does not make an address', () => {
  assert.equal(searched('node.js'), 'node.js', 'js is not a top-level domain');
  assert.equal(searched('3.14'), '3.14');
  assert.equal(searched('what is google.com'), 'what is google.com', 'a host cannot contain a space');
  assert.equal(searched('300.1.1.1'), '300.1.1.1', 'the numbers of an IP address stop at 255');
});
test('addresses without a dot or with a port', () => {
  assert.equal(opened('localhost:3000/shop'), 'http://localhost:3000/shop');
  assert.equal(opened('192.168.0.1'), 'http://192.168.0.1/');
  assert.equal(opened('Google.COM/maps?q=dhaka'), 'https://google.com/maps?q=dhaka');
});
test('a scheme settles it', () => { assert.equal(opened('http://intranet/wiki'), 'http://intranet/wiki'); });
test('special characters survive the trip to the search engine', () => {
  assert.equal(searched('c++ & c# = ?'), 'c++ & c# = ?', 'encode the text before you put it into a URL');
});
test('a name needs a dot with something on both sides, and 255 is still a number of an address', () => {
  assert.equal(searched('com'), 'com');
  assert.equal(searched('.com'), '.com');
  assert.equal(opened('255.255.255.0'), 'http://255.255.255.0/');
  assert.equal(searched('1.1.1.1e1'), '1.1.1.1e1', 'digits only');
});
```

```ts solution
function destination(typed: string): string {
  const text = typed.trim();
  if (/^https?:\/\//i.test(text)) return text;
  const host = text.split(/[/?#:]/)[0].toLowerCase();
  const numbers = host.split('.');
  const isIp = numbers.length === 4 && numbers.every((n) => /^\d{1,3}$/.test(n) && Number(n) <= 255);
  const isName = numbers.length > 1 && numbers.every(Boolean) && TOP_LEVEL.has(numbers[numbers.length - 1]);
  if (!text.includes(' ') && (host === 'localhost' || isIp || isName)) return `${isName ? 'https' : 'http'}://${text}`;
  return `https://search.example/find?${new URLSearchParams({ q: text, from: 'addressbar' })}`;
}
```

```ts wrong | Puts the raw text into the search URL, so "c# &" loses its end
function destination(typed: string): string {
  const text = typed.trim();
  if (/^https?:\/\//i.test(text)) return text;
  const host = text.split(/[/?#:]/)[0].toLowerCase();
  const p = host.split('.');
  const local = host === 'localhost' || (p.length === 4 && p.every((n) => /^\d+$/.test(n) && Number(n) <= 255));
  const ok = local || (p.length > 1 && TOP_LEVEL.has(p[p.length - 1]));
  return !text.includes(' ') && ok ? `${local ? 'http' : 'https'}://${text}` : `https://search.example/find?q=${text}&from=addressbar`;
}
```

```ts wrong | Believes that every dot makes an address
function destination(typed: string): string {
  const text = typed.trim();
  if (/^https?:\/\//i.test(text)) return text;
  const host = text.split(/[/?#:]/)[0];
  if (!text.includes(' ') && (host === 'localhost' || host.includes('.'))) return `${/[a-z]$/i.test(host) && host !== 'localhost' ? 'https' : 'http'}://${text}`;
  return `https://search.example/find?${new URLSearchParams({ q: text, from: 'addressbar' })}`;
}
```

hint: `text.split(/[/?#:]/)[0]` gives the host for text without a scheme.
hint: Check the numbers before the name. An IP address has dots as well, but its last part is no top-level domain.
hint: `encodeURIComponent` or `URLSearchParams` makes any text safe inside a query.
why: A wrong answer in one direction shows an error page to somebody who asked a question. In the other direction it is worse: the name of a private machine, typed as an address, is sent to a search company.

## code | ascii-host | Rewrite the hostname into plain ASCII
see: s07

DNS knows only `a-z`, `0-9`, `-` and `.`, so `münchen.de` travels as `xn--mnchen-3ya.de`. The function `punycode(label)` is given. It does the arithmetic for one label, the text between two dots.

Write `asciiHost(host)`. Put the host into lower case, and into the Unicode form NFC with `normalize('NFC')`, because one `ü` can be stored in two ways. Then rewrite each label that contains a character outside ASCII as `xn--` followed by its Punycode. Leave the other labels alone.

```ts setup
// Punycode, RFC 3492: the ASCII letters first, then the positions of the others as numbers.
function punycode(label: string): string {
  const input = [...label].map((c) => c.codePointAt(0)!);
  const basic = input.filter((c) => c < 128);
  let out = basic.map((c) => String.fromCharCode(c)).join('') + (basic.length ? '-' : '');
  let n = 128; let delta = 0; let bias = 72; let done = basic.length;
  const digit = (d: number) => String.fromCharCode(d < 26 ? d + 97 : d + 22);
  while (done < input.length) {
    const m = Math.min(...input.filter((c) => c >= n));
    delta += (m - n) * (done + 1); n = m;
    for (const c of input) {
      if (c < n) delta += 1;
      if (c !== n) continue;
      let q = delta;
      for (let k = 36; ; k += 36) {
        const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
        if (q < t) break;
        out += digit(t + ((q - t) % (36 - t)));
        q = Math.floor((q - t) / (36 - t));
      }
      out += digit(q);
      delta = Math.floor(delta / (done === basic.length ? 700 : 2)); delta += Math.floor(delta / (done + 1));
      let k = 0;
      while (delta > 455) { delta = Math.floor(delta / 35); k += 36; }
      bias = k + Math.floor((36 * delta) / (delta + 38));
      delta = 0; done += 1;
    }
    delta += 1; n += 1;
  }
  return out;
}
```

```ts starter
function asciiHost(host: string): string {
  return `xn--${punycode(host)}`;
}
```

```ts tests
test('an ASCII name is left alone', () => { assert.equal(asciiHost('google.com'), 'google.com'); });
test('only the label with the foreign letter changes', () => {
  assert.equal(asciiHost('münchen.de'), 'xn--mnchen-3ya.de');
  assert.equal(asciiHost('www.bücher.example'), 'www.xn--bcher-kva.example');
});
test('each label is rewritten separately', () => { assert.equal(asciiHost('例え.テスト'), 'xn--r8jz45g.xn--zckzah'); });
test('capital letters lead to the same name', () => { assert.equal(asciiHost('MÜNCHEN.de'), 'xn--mnchen-3ya.de'); });
test('a u with two separate dots is the same letter', () => {
  assert.equal(asciiHost('mu\u0308nchen.de'), 'xn--mnchen-3ya.de', 'some keyboards and file names store ü as u plus a combining mark');
});
```

```ts solution
function asciiHost(host: string): string {
  return host
    .toLowerCase()
    .normalize('NFC')
    .split('.')
    .map((label) => (/[^\x00-\x7f]/.test(label) ? `xn--${punycode(label)}` : label))
    .join('.');
}
```

```ts wrong | Encodes the whole host at once, dots included
function asciiHost(host: string): string {
  const h = host.toLowerCase().normalize('NFC');
  return /[^\x00-\x7f]/.test(h) ? `xn--${punycode(h)}` : h;
}
```

```ts wrong | Skips normalize, so the same name has two addresses
function asciiHost(host: string): string {
  return host.toLowerCase().split('.').map((label) => (/[^\x00-\x7f]/.test(label) ? `xn--${punycode(label)}` : label)).join('.');
}
```

hint: Split at the dots, change each label, join with dots.
hint: `/[^\x00-\x7f]/.test(label)` is true when a label contains anything outside ASCII.
why: Everything after this point, from the DNS query to the certificate check, sees only the `xn--` form. Two texts that look the same to a reader but are stored differently would be two different sites without the normalizing step.

## code | lookalike | Unmask a name that only looks right
see: s07

An attacker registers a name in which the two letters `о` of `gооgle.com` are Cyrillic. On the screen it cannot be told from the real one. Its ASCII form is plainly different: `xn--ggle-55da.com`.

Write `shownInBar(host)`. It returns the text that the address bar shows: the host itself, or its ASCII form if any label mixes letters of two scripts. The scripts to know are Latin, Cyrillic and Greek. Digits and hyphens belong to no script. `asciiHost` from the last task is given.

```ts setup
const KNOWN: Record<string, string> = {
  'gооgle': 'xn--ggle-55da', 'münchen': 'xn--mnchen-3ya', 'пример': 'xn--e1afmkfd', 'αpple': 'xn--pple-zld', 'москва24': 'xn--24-6kch3bloy', 'москвα': 'xn--mxa1xxahks',
};
// A shortened version of the last task, enough for the names in this one.
const asciiHost = (host: string): string => host.split('.').map((label) => KNOWN[label] ?? label).join('.');
const SCRIPTS = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u];
```

```ts starter
function shownInBar(host: string): string {
  return host;
}
```

```ts tests
test('the real google.com is shown as it is', () => { assert.equal(shownInBar('google.com'), 'google.com'); });
test('Latin with Cyrillic letters is unmasked', () => {
  assert.equal(shownInBar('gооgle.com'), 'xn--ggle-55da.com', 'the two letters о in this name are Cyrillic');
});
test('Latin with a Greek letter is unmasked', () => { assert.equal(shownInBar('αpple.com'), 'xn--pple-zld.com'); });
test('Cyrillic with a Greek letter is unmasked too', () => {
  assert.equal(shownInBar('москвα.com'), 'xn--mxa1xxahks.com', 'the last letter of this name is a Greek alpha. Any two scripts in one label are suspicious');
});
test('an honest foreign name stays readable', () => {
  assert.equal(shownInBar('münchen.de'), 'münchen.de', 'ü is a Latin letter');
  assert.equal(shownInBar('пример.com'), 'пример.com', 'one script in each label is fine, even when the labels differ');
});
test('digits do not count as a second script', () => { assert.equal(shownInBar('москва24.com'), 'москва24.com'); });
```

```ts solution
function shownInBar(host: string): string {
  const mixed = host.split('.').some((label) => SCRIPTS.filter((script) => script.test(label)).length > 1);
  return mixed ? asciiHost(host) : host;
}
```

```ts wrong | Looks at the whole host, so every Cyrillic name under .com is punished
function shownInBar(host: string): string {
  return SCRIPTS.filter((script) => script.test(host)).length > 1 ? asciiHost(host) : host;
}
```

```ts wrong | Shows the ASCII form for every foreign letter
function shownInBar(host: string): string {
  return asciiHost(host);
}
```

hint: `SCRIPTS.filter((script) => script.test(label)).length` tells you how many scripts a label uses.
hint: Judge each label alone. The `.com` at the end is always Latin.
why: This rule is one of several that real browsers use, and it is not enough alone: a name written entirely in Cyrillic letters that all have Latin twins passes it. So browsers add lists of such names, and a password manager is still the better guard, because it compares the characters and not their looks.

## code | hsts | Refuse plain HTTP
see: s08

Some sites asked never to be contacted without encryption. The browser ships with a preloaded list and adds to it whatever sites tell it later in the header `Strict-Transport-Security`.

Finish the class.

- `mustUseHttps(host, now)` is true when the host itself is on either list, or when a parent domain is on it with `sub: true`. A learned entry counts only while `now` is before `until`.
- `learn(host, header, overHttps, now)` stores an entry until `now` plus `max-age` seconds. `includeSubDomains` sets `sub`, in any mix of upper and lower case. `max-age=0` deletes the learned entry. A header that arrived over plain HTTP is ignored, because anybody on the way could have written it.

```ts setup
interface Entry { sub: boolean; until: number }
const PRELOADED = new Map<string, Entry>([
  ['bank.example', { sub: true, until: Infinity }],
  ['shop.example', { sub: false, until: Infinity }],
]);
```

```ts starter
class Hsts {
  private learned = new Map<string, Entry>();

  mustUseHttps(host: string, now: number): boolean {
    return PRELOADED.has(host);
  }

  learn(host: string, header: string, overHttps: boolean, now: number): void {
  }
}
```

```ts tests
const YEAR = 31536000;
test('the preloaded list protects the very first visit', () => {
  const h = new Hsts();
  assert.equal(h.mustUseHttps('bank.example', 0), true);
  assert.equal(h.mustUseHttps('news.example', 0), false);
});
test('subdomains are covered only when the entry says so', () => {
  const h = new Hsts();
  assert.equal(h.mustUseHttps('login.eu.bank.example', 0), true, 'two levels below bank.example');
  assert.equal(h.mustUseHttps('cdn.shop.example', 0), false, 'shop.example did not include its subdomains');
});
test('what a site says later never weakens the preloaded entry', () => {
  const h = new Hsts();
  h.learn('bank.example', 'max-age=10', true, 0);
  assert.equal(h.mustUseHttps('login.bank.example', 5), true, 'the header said nothing about subdomains, and the preloaded entry still does');
  assert.equal(h.mustUseHttps('bank.example', 20), true, 'the learned entry has run out, and the preloaded one has not');
});
test('a name that only ends the same is a different site', () => {
  assert.equal(new Hsts().mustUseHttps('notbank.example', 0), false, 'compare whole labels, not the end of the text');
});
test('a site can ask for it in a header, for a limited time', () => {
  const h = new Hsts();
  h.learn('news.example', `max-age=${YEAR}; IncludeSubDomains`, true, 100);
  assert.equal(h.mustUseHttps('news.example', 200), true);
  assert.equal(h.mustUseHttps('m.news.example', 200), true);
  assert.equal(h.mustUseHttps('news.example', 100 + YEAR), false, 'the entry has run out');
});
test('a header over plain HTTP changes nothing', () => {
  const h = new Hsts();
  h.learn('news.example', 'max-age=1000', false, 0);
  assert.equal(h.mustUseHttps('news.example', 1), false);
  h.learn('news.example', 'max-age=1000', true, 0); h.learn('news.example', 'max-age=0', false, 1);
  assert.equal(h.mustUseHttps('news.example', 2), true, 'an attacker on the network could switch the protection off');
});
test('max-age=0 over HTTPS takes a learned entry back', () => {
  const h = new Hsts();
  h.learn('news.example', 'max-age=1000', true, 0); h.learn('news.example', 'max-age=0', true, 1);
  assert.equal(h.mustUseHttps('news.example', 2), false);
});
```

```ts solution
class Hsts {
  private learned = new Map<string, Entry>();

  mustUseHttps(host: string, now: number): boolean {
    const labels = host.split('.');
    return labels.some((_, i) => {
      const name = labels.slice(i).join('.');
      return [PRELOADED.get(name), this.learned.get(name)].some((e) => e && now < e.until && (i === 0 || e.sub));
    });
  }

  learn(host: string, header: string, overHttps: boolean, now: number): void {
    const age = /max-age="?(\d+)/i.exec(header);
    if (!overHttps || !age) return;
    if (Number(age[1]) === 0) this.learned.delete(host);
    else this.learned.set(host, { sub: /includesubdomains/i.test(header), until: now + Number(age[1]) });
  }
}
```

```ts wrong | Compares the end of the text, so notbank.example counts as bank.example
class Hsts {
  private learned = new Map<string, Entry>();
  mustUseHttps(host: string, now: number): boolean {
    return [...PRELOADED, ...this.learned].some(([name, e]) => now < e.until && (host === name || (e.sub && host.endsWith(name))));
  }
  learn(host: string, header: string, overHttps: boolean, now: number): void {
    const age = Number(/max-age=(\d+)/i.exec(header)?.[1] ?? NaN);
    if (!overHttps || Number.isNaN(age)) return;
    if (age === 0) this.learned.delete(host); else this.learned.set(host, { sub: /includesubdomains/i.test(header), until: now + age });
  }
}
```

```ts wrong | Looks at the preloaded list only when nothing was learned, so a short header weakens it
class Hsts {
  private learned = new Map<string, Entry>();
  mustUseHttps(host: string, now: number): boolean {
    const labels = host.split('.');
    return labels.some((_, i) => {
      const e = this.learned.get(labels.slice(i).join('.')) ?? PRELOADED.get(labels.slice(i).join('.'));
      return e !== undefined && now < e.until && (i === 0 || e.sub);
    });
  }
  learn(host: string, header: string, overHttps: boolean, now: number): void {
    const age = Number(/max-age=(\d+)/i.exec(header)?.[1] ?? NaN);
    if (!overHttps || Number.isNaN(age)) return;
    if (age === 0) this.learned.delete(host); else this.learned.set(host, { sub: /includesubdomains/i.test(header), until: now + age });
  }
}
```

```ts wrong | Believes a header that came over plain HTTP
class Hsts {
  private learned = new Map<string, Entry>();
  mustUseHttps(host: string, now: number): boolean {
    return [...PRELOADED, ...this.learned].some(([name, e]) => now < e.until && (host === name || (e.sub && host.endsWith(`.${name}`))));
  }
  learn(host: string, header: string, overHttps: boolean, now: number): void {
    const age = Number(/max-age=(\d+)/i.exec(header)?.[1] ?? NaN);
    if (Number.isNaN(age)) return;
    if (age === 0) this.learned.delete(host); else this.learned.set(host, { sub: /includesubdomains/i.test(header), until: now + age });
  }
}
```

hint: Take the host apart at the dots and look up `login.eu.bank.example`, then `eu.bank.example`, then `bank.example`, then `example`.
hint: The first name you look up is the host itself, so `sub` does not matter for it. For all the others it does.
why: The header protects from the second visit on. The attacker's chance is the first one, and only the preloaded list or trying HTTPS first closes it. The dot in the comparison is a real trap: without it your rule covers names that never asked for it, and one of them that has no HTTPS simply stops loading.
