# AUTHORING.md — how a chapter of *SQL and NoSQL* is written

This book uses the build system and design of *The System Design Fieldbook* and *Behind the Login* (same author).
Read this file, then `DATA.md`, then **read the finished exemplar chapter `src/chapters/joins.html` in full**: it
shows every component in this book's markup (runnable SQL, a row-flow figure, a prediction, quick checks, an
exercise, callouts, key points, sources). Copy its patterns and its tone.

## 0. What this book is

- **Reader:** a working developer who has used a database through an ORM or through queries someone else wrote.
  They can program (TypeScript is their home language). Do not explain what a function or an HTTP request is.
  Do explain every database idea from the ground: assume they have never been told what a join *does*.
- **Level:** basic to intermediate. Stop where the System Design Fieldbook starts: storage engines, replication,
  partitioning, consensus and distributed transactions belong there. Mention them in a sentence and point to it
  (`<a href="../system-design/">The System Design Fieldbook</a>`).
- **Promise:** concepts and real-life examples. Every idea follows the same path: the need (something Jhuri wants),
  the smallest query that does it, the real result, what happened row by row, the trap, and where the reader has
  met this in real products.
- **Not a big book.** Chapters are short. Depth comes from good examples, not from covering every option of a command.

## 1. Where a chapter lives
- The chapter: `src/chapters/<slug>.html` (slugs and order are in `src/outline.json`).
- Saved results of its runnable SQL: `src/results/<slug>.json` (written by `tools/results.mjs`; never by hand).
- Optional calculator script: `src/assets/widgets/<slug>.js` (loaded only on that chapter).
- Glossary detail for the terms the chapter defines: `src/glossary/<slug>.json` (see §15).
- Shared files (`../../packages/book-kit/{build.mjs,assets/*}`, `src/data/*`, `DATA.md`, `src/outline.json`, `tools/*`)
  affect every chapter. `build.mjs` here is a wrapper; the kit's options live under `"kit"` in `book.config.json`.
  Local browser extras (`btl.js`, `sqlbox.js`, `rd.css`, `vendor/`, fonts) stay in `src/assets/`.
  **Do not edit the shared files.** If you think one is wrong, say so in your final report.

## 2. Build and check (all must pass)
```sh
cd projects/sql-and-nosql  # from the 0i repository root
node tools/sql.mjs "SELECT name, city FROM customers LIMIT 3"   # try a query; prints what the book would show
node tools/sql.mjs --db big "EXPLAIN SELECT ..."                 # the same on the large tables
node tools/results.mjs <slug>                                    # run the chapter's runnable blocks, save results
node build.mjs --out /tmp/rd-<slug> --only <slug>                # render the chapter; fails on bad markup or links
python3 tools/prose.py <slug>                                    # style report: fix every line it prints
python3 tools/smoke.py /tmp/rd-<slug> <slug>                     # browser check: figures, questions, layout, and
                                                                 # every runnable query run in the page's PostgreSQL
mkdir -p /tmp/rd-<slug>-shots && python3 tools/shot.py /tmp/rd-<slug> <slug> /tmp/rd-<slug>-shots fig-a,fig-b
```
Order matters: `results.mjs` before `build.mjs` (the build refuses stale results), and re-run both after any change
to a runnable block. `shot.py` writes screenshots of the page top and of each listed figure after three steps, in
dark and light themes. **Open them with the Read tool** and fix overlapping labels, text outside its box, arrows
that miss their boxes. Every figure must be looked at once.

## 3. Chapter file skeleton
```html
<!--meta
{ "description": "One or two sentences for search engines (under 300 characters).",
  "lede": "Two or three sentences under the title: what the reader cannot do yet and will be able to do after.",
  "level": "Basic",
  "updated": "2026-11-16" }
-->

<h2 id="short-id">Section title in sentence case</h2>
<p>…</p>
… 5 to 8 h2 sections …

<div class="connects"><h4>Connects to</h4><ul><li><x-ref to="slug"></x-ref>: why it connects.</li></ul></div>

<section class="takeaways"><h2 id="takeaways">Key points</h2><ul><li>…</li></ul></section>

<section class="quiz"><h2 id="check">Check yourself</h2>
<details><summary>A question that needs reasoning, not recall?</summary><p>The answer with the reasoning.</p></details>
… 4 to 6 …
</section>

<section class="sources"><h2 id="sources">Sources and further reading</h2><ol>
  <li>PostgreSQL Global Development Group, <a href="https://www.postgresql.org/docs/current/queries-table-expressions.html">PostgreSQL documentation: Table expressions</a>.</li>
</ol></section>
```
`level` is `Basic` or `Intermediate` (given in your brief). The build adds title, crumbs, pills, rail, pager,
glossary and search. Do not write an `<h1>`. `<x-ref to="slug">` to a chapter that is not written yet is fine:
it renders as “not yet published” until that chapter exists.

## 4. Writing rules (enforced by `tools/prose.py`)
- American spelling. No em dash or en dash and no spaced hyphen as punctuation: use a colon, a comma, parentheses
  or a new sentence.
- Curly quotes in prose: “ ” and ’ (straight quotes only inside `<code>`, `<pre>` and attributes).
- Banned words: genuinely, honestly, straightforward, simply put, obviously, needless to say, leverage, utilize,
  delve, crucial, robust, seamless, in order to, very, really, basically, actually, just.
- Plain, direct sentences. Second person (“you”). No hype, no “powerful”, no “magic”. Say what a thing does.
- Inline names of tables, columns, keywords and commands go in `<code>`. SQL keywords are UPPER CASE, names are
  lower_snake_case.
- A term is wrapped in `<dfn>` once in the whole book, in its owner chapter (`DATA.md` §8). Define it in the
  sentence that first uses it. Elsewhere, use the word and link to the owner with `<x-ref to="slug">` once.
- Step captions in playable figures: 6 to 40 words each.
- Never present one technology as old and inferior and another as new and superior. Say what each costs.
- No invented company facts. A real-life example describes a kind of product (“a ride-hailing app”, “a bank
  transfer”, “a flash sale”) and what its database must do. Name a real company only when you cite its own
  engineering write-up or documentation in the sources.

## 5. Use Jhuri, and only Jhuri
Every example runs on the data in `DATA.md`. Open each section with something the shop needs, in one or two
sentences (“The support team wants every order with the customer’s name beside it”). Use the built-in cases in
`DATA.md` §4: they are there so that the traps appear with real rows. Do not add characters or dialogue.

## 6. Runnable SQL (PostgreSQL chapters)
```html
<pre data-lang="sql" data-run="shop" data-title="Each order with its customer">
SELECT o.id, c.name, o.status
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
ORDER BY o.id
LIMIT 5;
</pre>
```
The build prints the real result under the block, and the reader gets **Run** and **Edit** buttons that execute it
in their browser on the same PostgreSQL 18 (PGlite) and the same data. Rules:

- **Never type a result table by hand.** Results come from `node tools/results.mjs <slug>`. In prose, quote numbers
  only after you have seen them in a result.
- Raw `<` and `>` are fine inside `<pre>`. Write `&amp;` for `&`.
- `data-run="shop"` is the seven Jhuri tables. `data-run="big"` adds `big_customers` and `big_orders` (index chapter).
- Blocks on a page run **in order on one database**, so a block sees what earlier blocks changed. If a block
  changes data, either that is the point (and later blocks build on it) or put `data-reset="1"` on the next block
  that should see fresh data. Prefer wrapping a demonstration in `BEGIN; … ROLLBACK;` inside one block when you
  only want to show an effect.
- A block must finish its own transaction: `BEGIN` needs a `COMMIT` or `ROLLBACK` in the same block.
- No clock and no randomness: `now()`, `CURRENT_DATE`, `random()` and friends would give the reader a different
  result. Use literal dates (the book’s “now” is 2026-10-29). The tool rejects them.
- Always give an `ORDER BY` when you print more than one row, with a tie-breaker, so the order is the same on
  every run. (When the lesson is that order is undefined without it, say so in prose instead.)
- `data-expect="error"`: the block is meant to fail, and the error message is shown as its result. Use it: error
  messages teach. Without it, a failing block fails the build.
- `data-max="8"`: print at most 8 rows (default 12). Keep results short: select few columns, add `LIMIT`.
- `data-show="none"`: run it but print no result (setup statements).
- `data-kind` works as on any code block (`flawed`, `fixed`, `slow`, `fast`).
- `EXPLAIN` is fine. For `EXPLAIN ANALYZE` use `EXPLAIN (ANALYZE, TIMING OFF, SUMMARY OFF, BUFFERS OFF)` so the
  output is the same on every run. Costs are estimates in arbitrary units; never present them as milliseconds.
- Limits of the in-page engine: one connection (no two sessions at once), no extensions, PostgreSQL 18. Timings in
  a browser mean little; talk about rows read and plan shape, not milliseconds.
- SQL that is not meant to run (a fragment, another dialect, a pattern with placeholders) is a plain
  `<pre data-lang="sql">` without `data-run`, usually with `data-kind="illustrative"`.

Aim for 8 to 16 runnable blocks in a SQL chapter. The reader should be able to change one thing in each and learn
something; say what to try (“Change <code>LEFT</code> to <code>INNER</code> and run it again”) at least three times
per chapter.

### 6.1 Practice questions (“Write it yourself”)
The SQL chapters from `select` to `window-functions` end with a section `<h2 id="write-it">` of 6 to 8 questions
that the reader answers from an empty editor; `schema-design` ends with one design brief (`<h2 id="your-design">`).
`assets/sqlbox.js` adds the editor and a **Check** button, and judges the reader’s SQL the way the labs do
(a copy of `shared/lab/sql.js`): the reader’s query and the answer run on fresh data and their results are compared.
```html
<div class="drill" data-qid="select-d1" data-ordered="1">
<p class="drill-q"><b>1.</b> The question, naming every column of the result and its order.</p>
<script type="application/json" class="drill-check">{"variant": "INSERT … extra rows that catch a lucky query", "wrong": [["what the mistake does, lower case, no full stop", "SELECT …"]]}</script>
<details class="drill-answer"><summary>One answer and its result</summary>
<pre data-lang="sql" data-run="shop" data-title="Answer 1">SELECT …</pre>
</details>
</div>
```
`data-ordered` when the order of rows counts. `"verify"` (statements, each after a `-- name` comment line) and
`"before"` work as in a lab’s `sql` task. Put `data-reset="1"` on the first answer of a chapter. Raw `<` and `>`
are fine inside the JSON. Run `node tools/drills.mjs <slug>`: an empty editor must fail, the answer must pass, and
every mistake must be caught, by both the lab judge and the page’s copy of it.

## 7. Other code
```html
<pre data-lang="ts" data-title="orders.ts" data-kind="flawed">
const rows = await sql.unsafe(`SELECT * FROM orders WHERE id = ${id}`);   // ✗ user input becomes SQL
</pre>
```
`data-lang`: `sql`, `ts`, `js`, `mongo` (MongoDB shell), `redis` (redis-cli session), `json`, `sh`, `text` (plain
output), `http`. `data-kind`: `flawed` (intentionally wrong), `fixed`, `slow`, `fast`, `illustrative`, `pseudo`,
`runnable`, `config`, `session` (a real recorded session). Mark the lines that matter with a `// ✗ why` or
`// ✓ why` comment (`-- ✗` in SQL, `# ✗` in shell); they get tinted.

**Real sessions.** MongoDB, Redis, DynamoDB and two-session PostgreSQL examples cannot run in the page. Run them
on the real engines in this workspace (your brief says which and how), then paste what happened, trimmed with `…`
where long, as `data-kind="session"`. Do not write output from memory. Redis sessions show the prompt:
```html
<pre data-lang="redis" data-kind="session" data-title="A cart is a hash">
127.0.0.1:6379> HSET cart:1 9 2 10 1
(integer) 2
127.0.0.1:6379> HGETALL cart:1
1) "9"
2) "2"
…
</pre>
```
MongoDB shell blocks show the command, then the output as a second block with `data-lang="json"` or `text`.

## 8. Figures: every flow is playable
At least two playable figures per chapter. Three kinds; use the first wherever rows are involved.

### 8.1 Row-flow figures: `x-rows` (how a query works on rows)
```html
<script type="text/x-rows" data-id="fig-inner-join" data-title="An inner join, one order at a time" data-caption="One sentence that says what to notice.">
table orders: id | customer_id
1001 | 1
1002 | 2

table customers: id | name
1 | Ayesha Rahman
2 | Tanvir Ahmed
11 | Shirin Sultana

result out "Result": id | name
1001 | Ayesha Rahman
1002 | Tanvir Ahmed

layout: orders | customers | out
step orders.1 +customers.1 -> out.1 || Order 1001 has customer_id 1. The join finds the customer whose id is 1. ## Rows out: 1
step orders.2 +customers.2 -> out.2 || Order 1002 belongs to customer 2. ## Rows out: 2
step !customers.3 || No order points at Shirin, so an inner join never produces a row for her. ## Rows out: 2
</script>
```
- `table NAME ["Title"]: col | col` then one line per row: a table that is there from the start.
- `result NAME ["Title"]: …`: a table whose rows are hidden until a step sends them there with `-> NAME.n`.
- `layout: a / b | c`: columns left to right separated by `|`; tables stacked in a column with `/`. Default: one
  column per table in the order declared. Total width is limited (the build tells you); use few, short columns
  and real but short values (first names are fine in figures).
- `step REFS [-> TARGETS] || caption ## State: value; Other: value`
  - `T.2` lights row 2 of table T in blue (being read); `T.2..4` rows 2 to 4; `T.*` every row; `T.2.city` one cell.
  - `+T.2` lights it green (a match, kept); `!T.2` red (rejected, no match); `-T.2` crosses the row out from this
    step on (filtered away).
  - after `->`: rows of a `result` table that appear in this step (`out.1`, `out.1..3`). Lines are drawn from the
    rows read to the row that appears, passing through tables in between.
  - A cell written `?text` is hidden until a step names it after `->` (`-> t.3.rank`): use it to fill in a
    computed column step by step (window functions, running totals).
  - `|| caption` is required, 6 to 40 words. `## Key: value; Key2: value2` is the state shown under the caption
    (changed values are highlighted): counters such as rows read, rows out, running total.
- Use the real rows from `DATA.md`, 3 to 6 per table, chosen so that every interesting case appears once
  (a match, a second match, a miss, a NULL).
- 4 to 9 steps. One idea per step.

### 8.2 Request flows: `x-seq` (who talks to whom, in order)
For application ↔ database conversations: cache-aside, a transaction between two sessions, N+1 queries, a pool.
```html
<script type="text/x-seq" data-id="fig-cache-aside" data-title="Cache-aside: read through the cache" data-caption="What to notice." data-scenes="miss=Cache miss|hit=Cache hit">
actors: Browser | Jhuri app | Redis* | PostgreSQL*
Browser -> Jhuri app : GET /products/9 || The customer opens the tea page.
[miss] Jhuri app -> Redis : GET product:9 @ GET product:9 || The app asks the cache first. ## Cache: empty
[miss] Redis --> Jhuri app : (nil) {err} || Nothing there: a cache miss.
[miss] Jhuri app -> PostgreSQL : SELECT … WHERE id = 9 @ SELECT || So it reads the row from the database.
[miss] note Jhuri app : SET product:9 … EX 300 {ok} || And stores a copy for five minutes. ## Cache: product:9 (300 s)
[hit] Jhuri app -> Redis : GET product:9 || …
</script>
```
- `actors:` left to right; append `*` to a data store. `A -> B : label` request (blue); `A --> B : label` response
  (dashed); `note A : label` a box on A's lifeline.
- `[miss hit]` scene ids the step belongs to (omit: all scenes). `data-scenes="id=Label|id2=Label2"`.
- `{err}` failure color, `{ok}` success color, `{async}` later. `@ chip` short text (≤ 28 chars) that travels along
  the arrow; needed when the label is longer than 28 characters. Labels must fit between the two actors (about
  6.4 px per character): keep them short and put detail in the caption.
- `|| caption` 6 to 40 words. `## Key: value` state after the step. `& ` at the start of a line: another message in
  the same step.

### 8.3 Hand-drawn figures (structure: a B-tree, a document, a key design, before and after)
Write SVG in the shared vocabulary and make it playable with `data-s` groups and `<ol class="steps">`:
```html
<figure class="fig wide" id="fig-btree">
<div class="frame">
<svg class="dg" viewBox="0 0 720 300" role="img" aria-labelledby="fig-btree-t fig-btree-d">
<title id="fig-btree-t">…</title>
<desc id="fig-btree-d">A full sentence description of the whole drawing.</desc>
<rect class="n store" x="20" y="40" width="140" height="50" rx="6"/><text class="tb mid" x="90" y="62">Root page</text><text class="ts mid" x="90" y="79">keys 1 to 200,000</text>
<g data-s="1"><path class="e sig" d="M160 65H300"/><text class="ts mid" x="230" y="58">1. follow</text></g>
<g data-s="2" data-packet="none"><rect class="n sig" x="300" y="40" width="140" height="50" rx="6"/><text class="tb mid" x="370" y="70">Leaf page</text></g>
</svg>
</div>
<ol class="steps">
  <li data-state="Pages read: 1">Caption for step 1 (6 to 40 words).</li>
  <li data-msg="none" data-state="Pages read: 2">Caption for step 2.</li>
</ol>
<figcaption>What to notice.</figcaption>
</figure>
```
Classes: boxes `rect.n` with `sig|store|async|fault|sunk|ghost`; edges `path.e` with `sig|store|async|fault|dash|none|both`
(arrowheads are automatic); group outlines `rect.grp`; text `text.tb` (bold), `.ts` (small), `.tl` (large),
`.mid`/`.end` anchors, `.mono`. Colors carry meaning: sig = a request or the thing being read, store = data at
rest or a match, async = later, fault = failure or rejection. Keep text at least 8 units inside its box; estimate
6.6 units per character at `.ts`, 7.4 at `.tb`. Before/after in the same place: add class `swap` to the figure,
put each state in `<g data-scene="id">` (every one except the first with `class="alt"`), and one
`<ol class="steps" data-scene="id" data-label="Label">` per state.

Every figure: unique `id` starting `fig-` (in x-rows and x-seq, `data-id`), a title, a caption that says what to
notice, and it must make sense with animation off (the steps print as a list).

## 9. Callouts and side notes
```html
<div class="note pitfall"><p><span class="label">Common mistake.</span> …</p></div>
<div class="note production"><p><span class="label">In real life.</span> Where the reader has met this: a kind of product and what its database does.</p></div>
<div class="note production"><p><span class="label">In production.</span> What changes on a real system.</p></div>
<div class="note interview"><p><span class="label">In an interview.</span> “A short answer the reader could say.”</p></div>
<aside class="sn"><b>Side note title</b><p>Skippable side knowledge: history, another dialect, a name for the thing.</p></aside>
```
Each chapter has at least two “In real life” callouts (or one section built around a real-life case), at least
two “Common mistake” callouts, and at most one interview callout. Other dialects (MySQL, SQLite, SQL Server) go in
side notes, only where the difference would bite.

## 10. Learning components
Quick check (2 or 3 per chapter, placed after the idea they test) and prediction (at least 1, placed **before**
the result it asks about: show the query as a plain non-runnable block or describe it, ask, then show the runnable
block with its result):
```html
<div class="mcq predict" data-qid="joins-p1" data-answer="b">
<p class="mcq-q">Question?</p>
<ol class="mcq-opts">
<li data-key="a">Option.<span class="why">Why it is wrong (or right). Every option gets an explanation.</span></li>
<li data-key="b">…<span class="why">…</span></li>
<li data-key="c">…<span class="why">…</span></li>
<li data-key="d">…<span class="why">…</span></li>
</ol>
</div>
<div class="mcq" data-qid="joins-q1" data-answer="c"> … same inner markup … </div>
```
`data-qid` is unique across the book: `<slug>-q1`, `<slug>-p1`, … Vary the position of the right answer.

Exercise (exactly 1 per chapter: a realistic Jhuri decision with several defensible options):
```html
<div class="exercise" data-best="c">
<h4>Short exercise title</h4>
<p>The need and the constraints.</p>
<ol class="ex-options">
<li data-key="a">Option.<div class="ex-note">What this option costs and where it breaks.</div></li>
… three or four plausible options …
</ol>
<div class="ex-analysis">
<h5>Recommended: C</h5><p>Why, with the assumptions.</p>
<h5>When this changes</h5><p>…</p>
</div>
</div>
```
Decision tree (optional, where a choice depends on a few questions):
```html
<div class="dtree">
<h4>Title</h4>
<script type="application/json">{"start":"a","nodes":{"a":{"q":"Question?","opts":[["Answer one","b"],["Answer two","r1"]]},"r1":{"r":"Result title","body":"<p>Recommendation, assumptions, what changes it.</p>"}}}</script>
<p class="dt-static">The same tree as one or two plain sentences, for readers without scripts.</p>
</div>
```

## 11. Calculators (optional; at most one, and only when a number decides something)
```html
<div class="widget" data-widget="index-size">
<h4>Title</h4><p>What it computes.</p>
<div class="controls"><label>Rows <output data-for="rows"></output><input type="number" name="rows" value="200000" min="1" max="1000000000"></label></div>
<dl class="results"><div><dt>Tree depth</dt><dd data-out="depth">…default value…</dd></div></dl>
<p class="verdict" data-out="verdict">…default text…</p>
</div>
```
Behavior goes in `src/assets/widgets/<slug>.js` as a self-contained IIFE using `window.BOOK_HELPERS`:
`val(root,name)`, `out(root,name,text)`, `bind(root,fn)` (runs fn now and on every input), `sig`, `compact`, `bytes`,
`duration`, `r1`, `make`. The markup must already contain the numbers the script produces for the default inputs.

## 12. Tables and comparisons
Whenever two things are confused or are alternatives (INNER vs LEFT, WHERE vs HAVING, RANK vs DENSE_RANK, embed
vs reference, Query vs Scan), compare them directly in a small `<table>`: what each does, when to use it, what
goes wrong. Then one paragraph on the difference that matters. At least one comparison table per chapter.
Do not compare things at different levels as if they competed (a data model is not a product).

## 13. Accuracy
- **SQL:** everything runnable is checked by running it. For claims about behavior that you do not demonstrate
  (what the standard says, what another dialect does, defaults, limits), verify against the PostgreSQL
  documentation (`https://www.postgresql.org/docs/current/`) with WebFetch/WebSearch. The engine is PostgreSQL 18.
- **MongoDB, Redis, DynamoDB:** run every example on the real engine in the workspace, and verify claims about
  limits, defaults and guarantees against the current official documentation. Version-specific facts say the
  version. Do not recall limits or defaults from memory: check them.
- Do not invent quotes, statistics, benchmarks or version numbers. No performance numbers unless measured here and
  described as “on this small data set”.
- Sources: 3 to 8 per chapter, primary (official documentation, the original paper), each one something you
  opened. Format as in §3.

## 14. Budget per chapter
3,200 to 4,600 words as counted by `tools/prose.py` (its count includes code, questions and figure captions; the exemplar is about 4,300). Over 5,000 is too long: cut. At least 2 playable
figures (SQL chapters: at least one `x-rows`). SQL chapters: 8 to 16 runnable blocks. At least 1 comparison table,
1 prediction, 2 or 3 quick checks, exactly 1 exercise, 4 to 6 check-yourself questions, at least 2 “In real life”
and 2 “Common mistake” callouts, key points (4 to 7 bullets), connects (2 to 4 links), 3 to 8 sources.
Tie-break when something must give: accuracy, then clarity, then examples, then coverage.

## 15. Glossary detail
For every term you wrap in `<dfn>`, add an entry to `src/glossary/<slug>.json` (see `src/glossary/joins.json`):
```json
{ "inner join": { "plain": "One sentence in plain language.", "example": "How it shows up in Jhuri.", "related": ["left join", "join condition"] } }
```
The key is the term exactly as written inside the `<dfn>`. `related` lists other defined terms by name.

## 16. Final report (what a chapter writer returns)
In at most 200 words: files written; word count and counts from `prose.py`; that `results.mjs`, `build.mjs`,
`prose.py` and `smoke.py` pass (paste the last line of each); which figures you looked at in screenshots; which
claims you verified against which documentation; any term you defined that was not in `DATA.md` §8; anything in a
shared file you believe is wrong. Do not paste the chapter.
