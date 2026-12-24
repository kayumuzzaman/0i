# How a lab is written

A lab lets a reader prove that they understood one chapter. It is one file, `labs/<book>/<chapter-slug>.lab.md`.
`scripts/labs.mjs` turns it into a page at `/labs/<book>/<slug>.html`, and `scripts/check-labs.mjs` proves that it works.
Read the three examples first: `system-design/partitioning`, `sql-and-nosql/joins` and `authentication-and-security/sessions`.

## What a good lab does

- It practises the **central idea of its own chapter**, not general knowledge near it. A reader who skipped the chapter should get stuck.
- The reader **builds, measures, fixes or breaks something**. They do not recall wording. "Write the function that decides X",
  "this code has the bug the chapter warns about, fix it", "tune these settings until the simulation meets the target".
- Tasks climb: a short first task that gives a quick win, then the main build, then a twist (an edge case, an attack, a failure, a bigger scale).
- **Failure messages teach.** A reader should learn what is wrong from the test's name and message without opening the solution.
- Every "wrong" version is a mistake people really make, usually the one the chapter's "Common mistakes" describes.
- `why:` connects the result to the consequence in a real system. It adds something, it does not repeat the task.
- Use the chapter's own names, numbers and story (Jhuri, WorkSphere, the photo app). Never contradict the chapter.

Size: 3 to 6 tasks, at least 2 of them hands-on (`code`, `text` or `sql`), 15 to 45 minutes. Three excellent tasks beat five thin ones.
Keep each solution under about 30 lines and each task's provided code under about 45 lines.

## File format

    ---
    title: Build a consistent hash ring        (what the reader does, in a few words)
    minutes: 35
    goal: One sentence: what they will have done or be able to do.
    viz: ring                                  (optional; only names listed in scripts/labs.mjs)
    ---
    One or two short paragraphs that set the scene.

    ## code | task-id | Task title
    see: id-of-the-chapter-section-it-practises
    Instructions. Say exactly what the function takes, returns, and does at the edges the tests check.

Then fences, each with a role after the language, then `hint:` lines and one `why:` line. A task title has no full stop.
A `hint:` or `why:` is one line, or continues on lines indented by two spaces. `see:` must be an `id` that exists in the chapter.

### `code`: TypeScript in the reader's browser

| Fence | Needed | What it is |
|---|---|---|
| ` ```ts setup ` | optional | Given code: types, a small simulator, a fake server. The reader can open it but not change it. |
| ` ```ts starter ` | yes | What the editor starts with. It must run, and it must fail the tests. |
| ` ```ts tests ` | yes | At least 2 `test('plain sentence', () => { … })` calls. They see the reader's names directly. |
| ` ```ts solution ` | yes | Passes every test. Must pass strict type checking. |
| ` ```ts wrong \| the mistake ` | 1 or more | A complete answer with one realistic mistake. The tests must catch it. |

Available: `test`, `assert.ok / equal / notEqual / deepEqual / close(actual, expected, tolerance) / match / throws / rejects`
(all take a last `msg` argument), `seeded(n)` (a random function with a fixed seed), `fakeClock(start)` (`now()`, `tick(ms)`, `set(ms)`),
`console.log` (shown to the reader), and the browser's own APIs that also exist in Node: `crypto.subtle`, `TextEncoder`, `URL`, `btoa`, `structuredClone`.
Not available: imports, `require`, the network, the DOM, the file system. Never use real time (`Date.now`, `setTimeout` for waiting) or
`Math.random`: a check must give the same result every time. A check stops after 8 seconds; aim for well under one.
The tests must accept any correct answer, not only one shaped like yours: test behaviour, not wording or private details.

### `text`: a header, a config file, JSON, a protocol message

Same fences, but the starter can be in any language (`http`, `json`, `yaml`, `nginx`, `text`) and the reader edits plain text.
The tests are TypeScript and read it from the string `answer`. Parse it; do not compare it with one exact text.

### `sql`: PostgreSQL 18 in the page, on the Jhuri data

Fences: `starter`, `solution`, at least one `wrong | …`, and optionally:
`before` (SQL that has already run), `variant` (extra rows; both answers run again on them, so a lucky query fails: use it whenever you can),
`verify` (statements run after the reader's SQL; their results are compared instead of the reader's own output. Use it for INSERT, UPDATE, DDL and
constraints. Start each statement with a comment line: it becomes the check's name.)
Lines: `ordered: yes` when the order of rows matters, `db: big` for the large tables of the index chapter.
No `now()`, `random()` or anything else that changes between runs.

### `number`, `order`, `sort`, `choice`

    ## number | id | Title
    field: Writes per second at peak || 11574 || 5% || writes/s      (label || answer || tolerance || unit)

    ## order | id | Title
    step: First step, in the right order (the page mixes them)       (4 to 8 steps, and only one defensible order)

    ## sort | id | Title
    item: a thing to classify || Group name || why it belongs there  (5 to 8 items, 2 to 4 groups)

    ## choice | id | Title
    option: An answer || right || why it is right                    (3 or 4 options; every one explains itself)
    option: Another || wrong || the misunderstanding behind it

A `sort` or `order` task needs a line of instructions under its header too, like every other task.

In code tests, the second argument of `assert.throws` and `assert.rejects` is a pattern for the error text; a message for the reader goes third.

For a number, give every input the reader needs in the text, and check your answer by running the arithmetic.

## Writing

Plain, direct sentences to "you". No long dashes. No hype, and none of: straightforward, simply put, leverage, utilize, crucial, robust, seamless, in order to.
American spelling, except in AI Engineering, which uses British spelling. Markdown allowed: paragraphs, lists, `code`, **bold**, *emphasis*, links, small tables, plain fences.
`||` separates fields, so do not use it inside them.

## Check it

    node scripts/check-labs.mjs <book>/<slug>              starter fails, solution passes, every mistake is caught
    node scripts/check-labs.mjs --types=tsc <book>/<slug>  the same, plus strict type checking of the solution and tests
    node scripts/check-labs.mjs --coverage                 every chapter has a lab
    node scripts/check-labs.mjs --answer <book>/<slug> <task-id> <file>   run any answer you like against a task
