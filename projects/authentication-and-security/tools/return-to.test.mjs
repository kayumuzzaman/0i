// The return address check that pages print must refuse what the chapters say it refuses.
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
