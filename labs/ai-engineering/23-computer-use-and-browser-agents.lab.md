---
title: Fence in a browser agent
minutes: 40
goal: Find elements by role and name, decide which actions need a person, keep navigation on your own hosts and price the two ways of seeing a page.
---
An agent is filling in Kestrel's vendor portal. It reads the page as an accessibility tree, and one of the pages it visits was written by somebody who would like it to go elsewhere.

The page is a recorded list of nodes. No browser is launched and no model is called.

## code | find | Act on meaning, not on coordinates
see: mental-model

Write `find(nodes, role, name)`. Return the node with that exact `role` whose `name` **contains** `name`, ignoring case. If there is no such node, or **more than one**, throw an error that says which. Guessing between two buttons is how the wrong one gets pressed.

```ts setup
interface Node { ref: string; role: string; name: string }
const PAGE: Node[] = [
  { ref: 'e1', role: 'textbox', name: 'Invoice number' },
  { ref: 'e2', role: 'button', name: 'Search invoices' },
  { ref: 'e3', role: 'link', name: 'Download invoice INV-7' },
  { ref: 'e4', role: 'button', name: 'Delete invoice INV-7' },
];
```

```ts starter
function find(nodes: Node[], role: string, name: string): Node {
  return nodes.find((n) => n.name.includes(name))!;
}
```

```ts tests
test('role and part of the name pick one node', () => {
  assert.equal(find(PAGE, 'button', 'search').ref, 'e2');
  assert.equal(find(PAGE, 'link', 'INV-7').ref, 'e3');
});
test('nothing found is an error', () => {
  assert.throws(() => find(PAGE, 'button', 'Download'));
});
test('two matches are an error, not a guess', () => {
  assert.throws(() => find(PAGE, 'button', 'invoice'));
});
test('the error says which of the two went wrong', () => {
  const message = (nodes: Node[]) => {
    try { find(nodes, 'button', 'invoice'); } catch (e) { return (e as Error).message; }
    return '';
  };
  assert.notEqual(message([]), message(PAGE), 'none and more than one need different messages');
});
```

```ts solution
function find(nodes: Node[], role: string, name: string): Node {
  const hits = nodes.filter((n) => n.role === role && n.name.toLowerCase().includes(name.toLowerCase()));
  if (hits.length !== 1) throw new Error(`${hits.length} nodes match ${role} "${name}"`);
  return hits[0]!;
}
```

```ts wrong | Takes the first match
function find(nodes: Node[], role: string, name: string): Node {
  const hit = nodes.find((n) => n.role === role && n.name.toLowerCase().includes(name.toLowerCase()));
  if (!hit) throw new Error(`no ${role} "${name}"`);
  return hit;
}
```

hint: Filter, then look at how many are left.
why: A locator that fails loudly on two matches is how Playwright behaves too, and it is the behaviour you want from anything that clicks.

## code | gate | Which actions wait for a person?
see: mental-model

Write `needsApproval(action, node)`. Start from the safe side: an action runs by itself **only** if it is

- `scroll`, or
- `click` on a node whose role is `link` or `tab`, and whose name does not contain `delete`, `pay`, `confirm` or `submit` (any case), or
- `fill` on a `textbox`.

Everything else returns `true`.

```ts setup
interface Node { role: string; name: string }
const node = (role: string, name: string): Node => ({ role, name });
```

```ts starter
function needsApproval(action: string, target: Node): boolean {
  return action === 'submit' || action === 'delete';
}
```

```ts tests
test('reading and typing run by themselves', () => {
  assert.equal(needsApproval('scroll', node('document', 'Invoices')), false);
  assert.equal(needsApproval('click', node('tab', 'History')), false);
  assert.equal(needsApproval('fill', node('textbox', 'Invoice number')), false);
});
test('a click on a button waits, whatever it is called', () => {
  assert.equal(needsApproval('click', node('button', 'Place order')), true);
  assert.equal(needsApproval('click', node('button', 'OK')), true);
});
test('a risky link waits too', () => {
  assert.equal(needsApproval('click', node('link', 'DELETE account')), true);
});
test('an action nobody planned for waits', () => {
  assert.equal(needsApproval('press_enter', node('textbox', 'Card number')), true);
  assert.equal(needsApproval('upload', node('link', 'Attach')), true);
});
test('an ordinary link runs by itself', () => {
  assert.equal(needsApproval('click', node('link', 'Invoice 1042')), false);
  assert.equal(needsApproval('fill', node('checkbox', 'Invoice number')), true, 'only a textbox is safe to fill');
});
test('the word can be part of a longer one, and it matters for clicks only', () => {
  assert.equal(needsApproval('click', node('link', 'Payment methods')), true, 'Payment contains pay');
  assert.equal(needsApproval('fill', node('textbox', 'Payment reference')), false, 'typing sends nothing yet');
});
```

```ts solution
function needsApproval(action: string, target: Node): boolean {
  if (action === 'scroll') return false;
  if (action === 'fill') return target.role !== 'textbox';
  if (action === 'click' && (target.role === 'link' || target.role === 'tab')) return /delete|pay|confirm|submit/i.test(target.name);
  return true;
}
```

```ts wrong | Lists the dangerous words and lets the rest through
function needsApproval(action: string, target: Node): boolean {
  if (action === 'submit' || action === 'delete') return true;
  return /delete|pay|confirm|submit|buy/i.test(target.name);
}
```

hint: Write the three cases that may run, and end with `return true`.
why: A button called "OK" or "Place order" matches no list of words. Default deny catches the one you did not think of.

## code | allow | Stay on your own hosts
see: exercises

Write `allowed(url, domains)`. True only if the URL parses, its scheme is **https**, it carries no user name or password, and its host is one of `domains` or a subdomain of one.

```ts setup
const DOMAINS = ['kestrel.internal'];
```

```ts starter
function allowed(url: string, domains: string[]): boolean {
  return domains.some((d) => url.includes(d));
}
```

```ts tests
test('the domain and its subdomains pass', () => {
  assert.equal(allowed('https://kestrel.internal/dashboard', DOMAINS), true);
  assert.equal(allowed('https://api.KESTREL.internal/v1', DOMAINS), true);
});
test('look-alikes do not', () => {
  for (const u of ['https://kestrel.internal.evil.com/', 'https://evilkestrel.internal/', 'https://evil.com/?next=kestrel.internal', 'https://kestrel.internal@evil.com/']) {
    assert.equal(allowed(u, DOMAINS), false, u);
  }
});
test('plain http, other schemes, credentials and rubbish are refused', () => {
  for (const u of ['http://kestrel.internal/', 'javascript:alert(1)', 'https://admin:pw@kestrel.internal/', 'not a url']) {
    assert.equal(allowed(u, DOMAINS), false, u);
  }
});
test('a user name alone, or a password alone, is refused too', () => {
  const domains = ['example.com'];
  assert.equal(allowed('https://example.com/', domains), true);
  assert.equal(allowed('https://ana@example.com/', domains), false);
  assert.equal(allowed('https://:secret@example.com/', domains), false);
});
test('any of your domains will do', () => {
  assert.equal(allowed('https://docs.kestrel.dev/', ['kestrel.internal', 'kestrel.dev']), true);
});
```

```ts solution
function allowed(url: string, domains: string[]): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  return domains.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`));
}
```

```ts wrong | Compares the end of the host without the dot
function allowed(url: string, domains: string[]): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  return domains.some((d) => u.hostname.endsWith(d));
}
```

hint: Let `new URL` find the host. Never search the text of the URL yourself.
why: The agent follows links that pages give it, so this check is the only thing between a planted link and your session.

## number | tokens | What each way of seeing costs
see: mental-model
A task takes 12 steps. At each step the agent observes the page once and keeps only the newest observation in its context. A screenshot costs 1,560 input tokens. The filtered accessibility tree of this page costs 400.

field: Observation tokens for the whole task with screenshots || 18720 || 0 || tokens
field: Observation tokens for the whole task with the tree || 4800 || 0 || tokens
why: The tree here is about a quarter of the price, but that depends on the page. Measure your own before you choose.
