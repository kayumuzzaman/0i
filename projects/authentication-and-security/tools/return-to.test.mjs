// The return address check that pages print must refuse what the chapters say it refuses, and the
// Next.js page must keep the two rules around its callback: public URLs, and who vouches for what.
// Each copy is run as printed, so a page cannot keep a weaker one than the book teaches.
//
//   node --test projects/authentication-and-security/tools/return-to.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const decode = (code) => code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

for (const chapter of ['sessions', 'nextjs-login']) {
  test(`safeReturnTo in ${chapter}.html keeps people on the site`, () => {
    const html = readFileSync(new URL(`../src/chapters/${chapter}.html`, import.meta.url), 'utf8');
    const printed = /export (function safeReturnTo[\s\S]*?\n\})\n/.exec(html);
    assert.ok(printed, 'the page prints the function');
    const safeReturnTo = new Function(`${stripTypeScriptTypes(decode(printed[1]))}; return safeReturnTo;`)();
    for (const bad of ['//evil.example', '/\\evil.example', '/.//evil.example', '/%2e//evil.example', '/a/..//evil.example',
      'https://evil.example', 'javascript:alert(1)', `/${'a'.repeat(5000)}`, '', null]) {
      assert.equal(safeReturnTo(bad), '/', String(bad).slice(0, 40));
    }
    assert.equal(safeReturnTo('/reports?month=9#top'), '/reports?month=9#top');
  });
}

const nextjs = decode(readFileSync(new URL('../src/chapters/nextjs-login.html', import.meta.url), 'utf8'));

test('admits in nextjs-login.html lets a connection vouch only for its own workspace', () => {
  const printed = /export (function admits[\s\S]*?\n\})\n/.exec(nextjs);
  assert.ok(printed, 'the page prints the function');
  const admits = new Function(`${stripTypeScriptTypes(printed[1])}; return admits;`)();
  const acme = { connectionId: 'conn_acme', ssoRequired: true };
  const globex = { connectionId: 'conn_globex', ssoRequired: true };
  const studioNorth = { ssoRequired: false };
  assert.equal(admits({ via: ['conn_acme'] }, acme), true);
  assert.equal(admits({ via: ['conn_acme'] }, studioNorth), false, 'another customer’s connection never counts');
  assert.equal(admits({ via: ['conn_acme'] }, globex), false);
  assert.equal(admits({ via: ['password'] }, studioNorth), true);
  assert.equal(admits({ via: ['password'] }, acme), false, 'SSO required');
  assert.equal(admits({ via: ['conn_acme', 'password'] }, globex), false);
  assert.equal(admits({ via: [] }, studioNorth), false, 'a token without via vouches for nothing');
});

test('the callback in nextjs-login.html never builds a URL from the internal request address', () => {
  const callback = /data-file="app\/auth\/callback\/route\.ts"[^>]*>([\s\S]*?)<\/pre>/.exec(nextjs);
  assert.ok(callback, 'the page prints the callback');
  assert.doesNotMatch(callback[1].replace(/\/\/ .*$/gm, ''), /req\.url\b/, 'behind a proxy, req.url names the internal host');
});
