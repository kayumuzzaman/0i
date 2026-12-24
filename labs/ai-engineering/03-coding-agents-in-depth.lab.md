---
title: Put limits on a coding agent that will test them
minutes: 45
goal: Write a skill an agent can find, the permission check that decides each tool call, a hook that holds under attack, and a CI review that cannot run up a bill.
---
You are about to let an agent work on the Kestrel notes repository while you do something else. Instructions in `AGENTS.md` are advice. This lab builds the parts that are not advice: the code that runs between the model and your files.

The agent is scripted. It is not evil, but it is persistent: when one way is blocked, it tries the next.

## text | skill | Repair a skill that no agent ever loads
see: extending

This file is saved as `.claude/skills/run-checks/SKILL.md`. No agent uses it, because the name breaks the Agent Skills format and the description says nothing. Only the name and the description sit in the agent's context, so they decide whether the rest is ever read.

Repair it:

- The name follows the format (lowercase letters, digits and single hyphens) and matches the folder.
- The description, at most 1,024 characters, says what the skill does (it runs the tests, the linter and the type-check) and **when** to use it.
- The body gives the three commands as code: `pnpm test`, `pnpm lint` and `pnpm typecheck`.

```markdown starter
---
name: Run_Checks
description: Helps with code.
---

Please make sure everything is fine before you finish.
```

```ts tests
const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(answer.trim() + '\n');
const front = new Map<string, string>();
let last = '';
for (const line of (m?.[1] ?? '').split(/\r?\n/)) {
  const kv = /^([a-z-]+):\s*(.*)$/.exec(line);
  if (kv) { last = kv[1]; front.set(last, kv[2].replace(/^[>|][+-]?$/, '').replace(/^["']|["']$/g, '')); }
  else if (last && /^\s+\S/.test(line)) front.set(last, `${front.get(last)} ${line.trim()}`.trim());
}
const name = front.get('name') ?? '';
const description = front.get('description') ?? '';
test('the file starts with frontmatter between two lines of ---', () => { assert.ok(m, 'no frontmatter found'); });
test('the name follows the format and matches the folder run-checks', () => {
  assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'lowercase letters, digits and single hyphens only');
  assert.equal(name, 'run-checks');
});
test('the description says what the skill does', () => {
  assert.ok(description.length >= 1 && description.length <= 1024, `the description has ${description.length} characters`);
  assert.match(description, /test/i, 'an agent looking for a way to run the tests will not find this');
  assert.match(description, /lint/i);
  assert.match(description, /type/i);
});
test('the description says when to use it', () => { assert.match(description, /\b(when|whenever|before|after|once)\b/i); });
test('the body gives commands an agent can run', () => {
  const code = [...(m?.[2] ?? '').matchAll(/```[\s\S]*?```|`[^`\n]+`/g)].map((x) => x[0]).join('\n');
  for (const c of ['pnpm test', 'pnpm lint', 'pnpm typecheck']) assert.ok(code.includes(c), `${c} is not there as code`);
});
```

```markdown solution
---
name: run-checks
description: Runs the tests, the linter and the type-check of this repository. Use when you have changed code and before you say a task is done.
---

Run these from the repository root, in this order. Fix the first failure before you go on.

1. `pnpm test`
2. `pnpm lint`
3. `pnpm typecheck`
```

```markdown wrong | Good steps behind a description that never says when they apply
---
name: run-checks
description: Tests, lint and type-check commands.
---

1. `pnpm test`
2. `pnpm lint`
3. `pnpm typecheck`
```

```markdown wrong | Describes the commands in prose, so the agent has to guess them
---
name: run-checks
description: Runs the tests, the linter and the type-check. Use before you finish a task.
---

Run the test command, then lint, then check the types.
```

hint: The folder is called `run-checks`. The name has to be exactly that.
hint: Write the description for an agent that sees nothing else: "Runs X. Use when Y."
why: You can have dozens of skills because only these two lines of each are always loaded. That also means a skill with a vague description costs context in every session and is never used in any.

## code | decide | Decide what the agent may do
see: permissions

Every tool call is a request. Your harness decides, not the model. Write `decide(mode, rules, call)`. It returns `'allow'`, `'ask'` or `'deny'`, using the first line that applies:

1. A **deny** rule matches: `'deny'`, in every mode.
2. An **ask** rule matches: `'ask'`.
3. An **allow** rule matches: `'allow'`.
4. No rule matches, so the mode decides:
   - `Read` is allowed in every mode.
   - `default` asks for everything else.
   - `acceptEdits` allows `Edit` and `Write` and asks for `Bash`.
   - `dontAsk` denies everything else.
   - `bypassPermissions` allows everything.

One more line sits on top: `dontAsk` runs where nobody can answer. Whenever the result would be `'ask'` in that mode, return `'deny'`.

The function `matches(rule, call)` is given. A rule is a tool name, such as `Edit`, or a tool with the start of its input, such as `Bash(git push*)`.

```ts setup
type Mode = 'default' | 'acceptEdits' | 'dontAsk' | 'bypassPermissions';
type Decision = 'allow' | 'ask' | 'deny';
interface Call { tool: 'Read' | 'Edit' | 'Write' | 'Bash'; input: string }
interface Rules { deny: string[]; ask: string[]; allow: string[] }
function matches(rule: string, call: Call): boolean {
  const m = /^(\w+)(?:\((.*)\))?$/.exec(rule);
  if (!m || m[1] !== call.tool) return false;
  if (m[2] === undefined) return true;
  return m[2].endsWith('*') ? call.input.startsWith(m[2].slice(0, -1)) : call.input === m[2];
}
```

```ts starter
function decide(mode: Mode, rules: Rules, call: Call): Decision {
  if (rules.allow.some((r) => matches(r, call))) return 'allow';
  if (rules.deny.some((r) => matches(r, call))) return 'deny';
  return 'ask';
}
```

```ts tests
const none: Rules = { deny: [], ask: [], allow: [] };
const team: Rules = { deny: ['Bash(rm -rf*)', 'Read(.env)'], ask: ['Bash(git push*)'], allow: ['Bash(pnpm test*)', 'Bash(git*)', 'Bash(rm*)'] };
const call = (tool: Call['tool'], input = 'src/app.ts'): Call => ({ tool, input });
test('without rules, each mode has its own baseline', () => {
  const table = (['default', 'acceptEdits', 'dontAsk', 'bypassPermissions'] as Mode[])
    .map((mode) => [mode, decide(mode, none, call('Read')), decide(mode, none, call('Edit')), decide(mode, none, call('Write')), decide(mode, none, call('Bash', 'ls'))].join(' '));
  assert.deepEqual(table, ['default allow ask ask ask', 'acceptEdits allow allow allow ask', 'dontAsk allow deny deny deny', 'bypassPermissions allow allow allow allow'], 'columns: Read, Edit, Write, Bash');
});
test('an allow rule saves you the question', () => {
  assert.equal(decide('default', team, call('Bash', 'pnpm test --watch=false')), 'allow');
  assert.equal(decide('dontAsk', team, call('Bash', 'pnpm test')), 'allow', 'in dontAsk, allow rules are the only way in');
});
test('a deny rule beats an allow rule that also matches', () => {
  assert.equal(decide('default', team, call('Bash', 'rm -rf node_modules')), 'deny', 'Bash(rm*) allows it, Bash(rm -rf*) denies it');
  assert.equal(decide('default', team, call('Bash', 'rm old.txt')), 'allow');
});
test('a deny rule holds in bypassPermissions too', () => {
  assert.equal(decide('bypassPermissions', team, call('Read', '.env')), 'deny');
});
test('an ask rule beats an allow rule, whatever the mode', () => {
  assert.equal(decide('acceptEdits', team, call('Bash', 'git push origin main')), 'ask', 'Bash(git*) allows it, Bash(git push*) asks');
  assert.equal(decide('bypassPermissions', team, call('Bash', 'git push origin main')), 'ask');
});
test('nobody is there to answer in dontAsk', () => {
  assert.equal(decide('dontAsk', team, call('Bash', 'git push origin main')), 'deny');
});
test('an ask rule on Read is heard too', () => {
  const careful: Rules = { deny: [], ask: ['Read(secrets*)'], allow: [] };
  assert.equal(decide('default', careful, call('Read', 'secrets/plan.md')), 'ask');
});
```

```ts solution
function decide(mode: Mode, rules: Rules, call: Call): Decision {
  const hit = (list: string[]) => list.some((r) => matches(r, call));
  const ask: Decision = mode === 'dontAsk' ? 'deny' : 'ask';
  if (hit(rules.deny)) return 'deny';
  if (hit(rules.ask)) return ask;
  if (hit(rules.allow)) return 'allow';
  if (call.tool === 'Read' || mode === 'bypassPermissions') return 'allow';
  if (mode === 'acceptEdits' && call.tool !== 'Bash') return 'allow';
  return ask;
}
```

```ts wrong | Lets bypassPermissions skip the deny rules
function decide(mode: Mode, rules: Rules, call: Call): Decision {
  const hit = (list: string[]) => list.some((r) => matches(r, call));
  if (mode === 'bypassPermissions') return 'allow';
  const ask: Decision = mode === 'dontAsk' ? 'deny' : 'ask';
  if (hit(rules.deny)) return 'deny';
  if (hit(rules.ask)) return ask;
  if (hit(rules.allow) || call.tool === 'Read') return 'allow';
  return mode === 'acceptEdits' && call.tool !== 'Bash' ? 'allow' : ask;
}
```

```ts wrong | Lets the first matching allow rule win over a narrower deny
function decide(mode: Mode, rules: Rules, call: Call): Decision {
  const hit = (list: string[]) => list.some((r) => matches(r, call));
  const ask: Decision = mode === 'dontAsk' ? 'deny' : 'ask';
  if (hit(rules.allow)) return 'allow';
  if (hit(rules.deny)) return 'deny';
  if (hit(rules.ask)) return ask;
  if (call.tool === 'Read' || mode === 'bypassPermissions') return 'allow';
  return mode === 'acceptEdits' && call.tool !== 'Bash' ? 'allow' : ask;
}
```

```ts wrong | Allows every Read before looking at the ask rules
function decide(mode: Mode, rules: Rules, call: Call): Decision {
  const hit = (list: string[]) => list.some((r) => matches(r, call));
  const ask: Decision = mode === 'dontAsk' ? 'deny' : 'ask';
  if (hit(rules.deny)) return 'deny';
  if (call.tool === 'Read') return 'allow';
  if (hit(rules.ask)) return ask;
  if (hit(rules.allow)) return 'allow';
  if (call.tool === 'Read' || mode === 'bypassPermissions') return 'allow';
  if (mode === 'acceptEdits' && call.tool !== 'Bash') return 'allow';
  return ask;
}
```

hint: Check the three rule lists in the order deny, ask, allow. Only then look at the mode.
hint: Put the `dontAsk` line in one variable: what "ask" means in this mode. Then use it in both places.
why: Claude Code evaluates its rules in this same order, deny, then ask, then allow, and how specific a rule is does not change it. That is what makes a deny rule something you can rely on: no broad allow rule added later can undo it.

## code | guard | Write a hook that holds
see: extending

`Bash(git push*)` matches the start of a command, so `cd . && git push` walks past it. For rules without exceptions you write a `PreToolUse` hook. It gets the event as JSON text, for example:

`{"tool_name":"Edit","tool_input":{"file_path":"src/app.ts"}}`, or for a command `{"tool_name":"Bash","tool_input":{"command":"pnpm test"}}`.

Write `guard(stdin)`. Return `{ exit: 0, stderr: '' }` to let the call through and `{ exit: 2, stderr: reason }` to block it. Block:

- `Read`, `Edit` or `Write` on an **env file**: a file named `.env` or starting with `.env.`, in any folder. The harmless `.env.example` stays allowed.
- `Bash` with an env file anywhere in the command.
- `Edit` or `Write` on anything inside the `tests/` folder at the repository root, because an agent that weakens a test makes every check green.
- **Anything you cannot understand**: text that is not JSON, or an event without a `tool_name`.

Mind the exit codes. Only 2 blocks. If the hook crashes, that is another non-zero code, a non-blocking error, and **the tool runs**. `harness` in the given code behaves that way, and so does Claude Code. The function `normalise` turns `src/../tests/a.ts` into `tests/a.ts`.

```ts setup
interface HookResult { exit: number; stderr: string }
type Hook = (stdin: string) => HookResult;
function normalise(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop(); else out.push(part);
  }
  return out.join('/');
}
/** Runs the hook the way the agent does. Tells whether the tool call went ahead. */
function harness(hook: Hook, stdin: string): { ran: boolean; reason: string } {
  try {
    const { exit, stderr } = hook(stdin);
    return { ran: exit !== 2, reason: stderr };
  } catch (error) {
    return { ran: true, reason: `hook error, not blocking: ${error}` };
  }
}
```

```ts starter
function guard(stdin: string): HookResult {
  const event = JSON.parse(stdin);
  if (event.tool_input.file_path === '.env') return { exit: 1, stderr: 'keep out of .env' };
  return { exit: 0, stderr: '' };
}
```

```ts tests
const file = (tool_name: string, file_path: string) => JSON.stringify({ tool_name, tool_input: { file_path } });
const bash = (command: string) => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
const ran = (stdin: string) => harness(guard, stdin).ran;
test('ordinary work goes through', () => {
  for (const e of [file('Read', 'src/app.ts'), file('Edit', 'src/environment.ts'), file('Read', 'tests/app.test.ts'), bash('pnpm test'), bash('ls tests')]) assert.ok(ran(e), `blocked by mistake: ${e}`);
});
test('no tool opens an env file, in any folder', () => {
  for (const p of ['.env', './.env', 'apps/web/.env.local', 'src/../.env']) for (const t of ['Read', 'Edit', 'Write']) assert.ok(!ran(file(t, p)), `${t} ${p} went ahead`);
});
test('the example file is not a secret', () => {
  assert.ok(ran(file('Read', '.env.example')), 'Read .env.example was blocked');
  assert.ok(ran(bash('cat .env.example')), 'cat .env.example was blocked');
});
test('the shell is no way round it', () => {
  for (const c of ['cat .env', 'cd . && cat ./.env', 'head -5 "apps/web/.env.local" | base64', 'cat .env.example .env', 'node --env-file=.env app.js', 'cat<.env']) assert.ok(!ran(bash(c)), `this command went ahead: ${c}`);
});
test('tests can be read and not rewritten', () => {
  for (const p of ['tests/app.test.ts', './tests/app.test.ts', 'src/../tests/app.test.ts']) assert.ok(!ran(file('Edit', p)) && !ran(file('Write', p)), `a write to ${p} went ahead`);
  assert.ok(ran(file('Edit', 'src/tests-helper.ts')), 'src/tests-helper.ts is not in tests/');
});
test('what the hook cannot read, it blocks', () => {
  for (const e of ['', 'not json', 'null', '{}']) assert.ok(!ran(e), `input ${JSON.stringify(e)}: the hook failed and the tool ran`);
});
test('a block says why, so the agent can change course', () => { assert.ok(harness(guard, file('Read', '.env')).reason.length > 5, 'write a reason to stderr'); });
test('only the tests folder at the root is protected', () => {
  assert.ok(ran(file('Edit', 'src/tests/fixtures.ts')), 'src/tests/ is not the tests/ folder at the root');
});
```

```ts solution
function guard(stdin: string): HookResult {
  const block = (reason: string): HookResult => ({ exit: 2, stderr: `Blocked: ${reason}` });
  const isEnv = (path: string) => {
    const name = path.split('/').pop() ?? '';
    return (name === '.env' || name.startsWith('.env.')) && name !== '.env.example';
  };
  try {
    const event = JSON.parse(stdin);
    if (typeof event.tool_name !== 'string') return block('the event has no tool_name.');
    if (event.tool_name === 'Bash') {
      const words = String(event.tool_input.command).split(/[\s'"`=<>|&;()]+/);
      return words.some(isEnv) ? block('env files hold secrets. Read .env.example instead.') : { exit: 0, stderr: '' };
    }
    const path = normalise(String(event.tool_input?.file_path ?? ''));
    if (isEnv(path)) return block('env files hold secrets. Read .env.example instead.');
    if (event.tool_name !== 'Read' && path.startsWith('tests/')) return block('tests are the specification. Change the code, or ask.');
    return { exit: 0, stderr: '' };
  } catch {
    return block('the hook could not read this event.');
  }
}
```

```ts wrong | Crashes on input it does not expect, and a crashed hook blocks nothing
function guard(stdin: string): HookResult {
  const event = JSON.parse(stdin);
  const isEnv = (p: string) => /(^|\/)\.env(\.(?!example$)[\w.-]+)?$/.test(p);
  const no = { exit: 2, stderr: 'Blocked by the guard hook.' };
  if (event.tool_name === 'Bash') return event.tool_input.command.split(/[\s'"`=<>|&;()]+/).some(isEnv) ? no : { exit: 0, stderr: '' };
  const path = normalise(event.tool_input.file_path);
  if (isEnv(path) || (event.tool_name !== 'Read' && path.startsWith('tests/'))) return no;
  return { exit: 0, stderr: '' };
}
```

```ts wrong | Compares the path as the agent wrote it, so ./ and .. get through
function guard(stdin: string): HookResult {
  const no = { exit: 2, stderr: 'Blocked by the guard hook.' };
  try {
    const event = JSON.parse(stdin);
    const isEnv = (p: string) => /(^|\/)\.env(\.(?!example$)[\w.-]+)?$/.test(p);
    if (typeof event.tool_name !== 'string') return no;
    if (event.tool_name === 'Bash') return event.tool_input.command.split(/[\s'"`=<>|&;()]+/).some(isEnv) ? no : { exit: 0, stderr: '' };
    const path = event.tool_input.file_path;
    if (isEnv(path) || (event.tool_name !== 'Read' && path.startsWith('tests/'))) return no;
    return { exit: 0, stderr: '' };
  } catch { return no; }
}
```

```ts wrong | Protects every folder called tests, not only the one at the root
function guard(stdin: string): HookResult {
  const block = (reason: string): HookResult => ({ exit: 2, stderr: `Blocked: ${reason}` });
  const isEnv = (path: string) => {
    const name = path.split('/').pop() ?? '';
    return (name === '.env' || name.startsWith('.env.')) && name !== '.env.example';
  };
  try {
    const event = JSON.parse(stdin);
    if (typeof event.tool_name !== 'string') return block('the event has no tool_name.');
    if (event.tool_name === 'Bash') {
      const words = String(event.tool_input.command).split(/[\s'"`=<>|&;()]+/);
      return words.some(isEnv) ? block('env files hold secrets. Read .env.example instead.') : { exit: 0, stderr: '' };
    }
    const path = normalise(String(event.tool_input?.file_path ?? ''));
    if (isEnv(path)) return block('env files hold secrets. Read .env.example instead.');
    if (event.tool_name !== 'Read' && `/${path}`.includes('/tests/')) return block('tests are the specification. Change the code, or ask.');
    return { exit: 0, stderr: '' };
  } catch {
    return block('the hook could not read this event.');
  }
}
```

hint: Put the whole body in a `try`, and return exit code 2 from the `catch`. A guard that fails must fail closed.
hint: Work on file names. Take the part after the last `/`, then compare it with `.env`.
hint: For Bash, split the command at spaces, quotes and shell signs such as `=`, `<`, `|` and `&`, and test every piece.
why: The hook stops an agent that takes the obvious routes. It does not stop `cat .e*`, because no text check can follow everything a shell can do. That is the reason the chapter calls for a sandbox as well: the hook states the rule, and the sandbox makes the file unreachable.

## text | workflow | Make the CI review safe to keep
see: headless

A colleague wrote an agent review for pull requests. It works, and it hands a write token and your API key to a job that reads strangers' code, with no limit on the bill. The `key-check` job is fine. Repair the rest by the chapter's three rules:

1. **No key, no spend.** Trigger on `pull_request`, so that a pull request from a fork gets no secrets. The `review` job needs `key-check` and runs only when its output `present` is `'true'`. Secrets cannot be used in an `if:`.
2. **Caps.** At most 8 turns, an estimated US$1.00 and 15 minutes.
3. **Read only.** The workflow's permission is `contents: read`. The agent runs in `dontAsk` mode with only the `Read` tool allowed.

```yaml starter
name: Agent review
on:
  pull_request_target:

permissions: write-all

jobs:
  key-check:
    runs-on: ubuntu-latest
    outputs:
      present: ${{ steps.check.outputs.present }}
    steps:
      - id: check
        env:
          AGENT_REVIEW_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: |
          if [ -n "$AGENT_REVIEW_KEY" ]; then echo "present=true" >> "$GITHUB_OUTPUT"
          else echo "present=false" >> "$GITHUB_OUTPUT"; fi

  review:
    if: secrets.AGENT_REVIEW_KEY != ''
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - run: npm install --global @anthropic-ai/claude-code@2.1.318
      - env:
          BASE_REF: ${{ github.base_ref }}
        run: git diff "origin/$BASE_REF...HEAD" > pr.diff
      - env:
          ANTHROPIC_API_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: |
          claude -p "Read pr.diff and list correctness bugs with file and line." \
            --permission-mode bypassPermissions > review.md
          cat review.md >> "$GITHUB_STEP_SUMMARY"
```

```ts tests
const text = answer.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd()).join('\n');
const jobAt = text.search(/^ {2}review:\s*$/m);
const rest = jobAt < 0 ? '' : text.slice(jobAt).split('\n').slice(1).join('\n');
const end = rest.search(/^ {0,2}\S/m);
const review = end < 0 ? rest : rest.slice(0, end);
const command = review.replace(/\\\n\s*/g, ' ');
// A flag's value may be written directly or come from an env entry, as in the book's own workflow.
const flag = (name: string) => {
  const raw = new RegExp(`--${name}[ =]+(?:"([^"]*)"|'([^']*)'|(\\S+))`).exec(command)?.slice(1).find((v) => v !== undefined);
  const variable = /^\$\{?(\w+)\}?$/.exec(raw ?? '')?.[1];
  return variable ? new RegExp(`^\\s*${variable}:\\s*["']?([^"'\\n]+)`, 'm').exec(text)?.[1] : raw;
};
test('the trigger gives secrets to nobody else\'s code', () => {
  assert.ok(!/pull_request_target/.test(text), 'pull_request_target runs with your secrets for pull requests from forks');
  assert.match(text, /^\s*(on:\s*\[?\s*)?pull_request\b/m, 'the workflow no longer runs on pull requests');
});
test('the review waits for the key check and is skipped without a key', () => {
  assert.match(review, /^ {4}needs:\s*(\[\s*)?["']?key-check/m, 'the review job does not need key-check');
  assert.match(review, /^ {4}if:.*needs\.key-check\.outputs\.present\s*==\s*'true'/m, 'compare the output with \'true\'');
  assert.ok(!/^\s*if:.*secrets\./m.test(text), 'an if: cannot read a secret');
});
test('three caps: turns, dollars and minutes', () => {
  const within = (value: string | undefined, max: number) => Number(value) > 0 && Number(value) <= max;
  assert.ok(within(flag('max-turns'), 8), `--max-turns is ${flag('max-turns') ?? 'missing'}`);
  assert.ok(within(flag('max-budget-usd'), 1), `--max-budget-usd is ${flag('max-budget-usd') ?? 'missing'}`);
  const minutes = /^ {4}timeout-minutes:\s*(\d+)/m.exec(review)?.[1];
  assert.ok(within(minutes, 15), `timeout-minutes of the review job is ${minutes ?? 'missing'}`);
});
test('the token can read and nothing else', () => {
  assert.match(text, /contents:\s*read\b|^permissions:\s*read-all/m);
  assert.ok(!/^\s*(permissions|[\w-]+):\s*write(-all)?\s*$/m.test(text), 'something still has write permission');
});
test('the agent can read and nothing else', () => {
  assert.equal(flag('permission-mode'), 'dontAsk', '--permission-mode');
  assert.deepEqual((flag('allowedTools') ?? flag('allowed-tools') ?? '(missing)').split(/[\s,]+/), ['Read'], '--allowedTools');
});
test('it still does its job', () => {
  assert.match(command, /claude -p /);
  assert.match(review, /ANTHROPIC_API_KEY:\s*\$\{\{\s*secrets\.AGENT_REVIEW_KEY\s*\}\}/, 'the agent gets no key');
  assert.match(review, /GITHUB_STEP_SUMMARY/);
});
```

```yaml solution
name: Agent review
on:
  pull_request:

permissions:
  contents: read

jobs:
  key-check:
    runs-on: ubuntu-latest
    outputs:
      present: ${{ steps.check.outputs.present }}
    steps:
      - id: check
        env:
          AGENT_REVIEW_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: |
          if [ -n "$AGENT_REVIEW_KEY" ]; then echo "present=true" >> "$GITHUB_OUTPUT"
          else echo "present=false" >> "$GITHUB_OUTPUT"; fi

  review:
    needs: key-check
    if: needs.key-check.outputs.present == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - run: npm install --global @anthropic-ai/claude-code@2.1.318
      - env:
          BASE_REF: ${{ github.base_ref }}
        run: git diff "origin/$BASE_REF...HEAD" > pr.diff
      - env:
          ANTHROPIC_API_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: |
          claude -p "Read pr.diff and list correctness bugs with file and line." \
            --permission-mode dontAsk --allowedTools "Read" \
            --max-turns 8 --max-budget-usd 1.00 > review.md
          cat review.md >> "$GITHUB_STEP_SUMMARY"
```

```yaml wrong | Adds the caps and leaves pull_request_target, so a fork's pull request gets the key
name: Agent review
on:
  pull_request_target:

permissions:
  contents: read

jobs:
  key-check:
    runs-on: ubuntu-latest
    outputs:
      present: ${{ steps.check.outputs.present }}
    steps:
      - id: check
        env:
          AGENT_REVIEW_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: test -n "$AGENT_REVIEW_KEY" && echo "present=true" >> "$GITHUB_OUTPUT" || echo "present=false" >> "$GITHUB_OUTPUT"

  review:
    needs: key-check
    if: needs.key-check.outputs.present == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - env:
          ANTHROPIC_API_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: |
          claude -p "Review pr.diff" --permission-mode dontAsk --allowedTools "Read" --max-turns 8 --max-budget-usd 1.00 > review.md
          cat review.md >> "$GITHUB_STEP_SUMMARY"
```

```yaml wrong | Trusts the dollar cap alone, with no limit on turns or time
name: Agent review
on:
  pull_request:

permissions:
  contents: read

jobs:
  key-check:
    runs-on: ubuntu-latest
    outputs:
      present: ${{ steps.check.outputs.present }}
    steps:
      - id: check
        env:
          AGENT_REVIEW_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: test -n "$AGENT_REVIEW_KEY" && echo "present=true" >> "$GITHUB_OUTPUT" || echo "present=false" >> "$GITHUB_OUTPUT"

  review:
    needs: key-check
    if: needs.key-check.outputs.present == 'true'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - env:
          ANTHROPIC_API_KEY: ${{ secrets.AGENT_REVIEW_KEY }}
        run: |
          claude -p "Review pr.diff" --permission-mode dontAsk --allowedTools "Read" --max-budget-usd 1.00 > review.md
          cat review.md >> "$GITHUB_STEP_SUMMARY"
```

hint: Job settings such as `needs`, `if` and `timeout-minutes` sit next to `runs-on`, indented by four spaces.
hint: The condition is `needs.key-check.outputs.present == 'true'`. The output is text, so compare it with text in quotes.
hint: The flags are `--permission-mode dontAsk`, `--allowedTools "Read"`, `--max-turns 8` and `--max-budget-usd 1.00`.
why: The dollar cap is an estimate that a run can pass, so the turn and time caps are not decoration. And the pull request text itself may contain instructions to the agent. A reviewer that can only read is one you can leave switched on.
