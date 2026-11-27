# AUTHORING.md — how a chapter of *Behind the Login* is written

This book uses the build system and design of *The System Design Fieldbook* (same author). Read this file, then
`STORY.md`, then **read the finished exemplar chapter `src/chapters/sessions.html` in full**: it shows every component
in this book's markup (x-seq with scenes and state, a hand-drawn playable figure with swapped scenes, a calculator,
quick checks, a prediction, an exercise, an attack walkthrough, an HTTP trace, flawed and fixed code). Copy its patterns.
For tone, compare with the Fieldbook's authentication, authorization, OAuth and cryptography chapters. Do not copy
Fieldbook prose; this book goes deeper and follows WorkSphere.

## 1. Where a chapter lives
- The chapter: `src/chapters/<slug>.html` (slugs and order are in `src/outline.json`; `STORY.md` §4 says what each covers).
- Optional calculator or lab script: `src/assets/widgets/<slug>.js` (loaded only on that chapter).
- Glossary detail for the terms the chapter defines: `src/glossary/<slug>.json` (see §16).
- Shared browser code (`book.css`, `book.js`, `figures.js`, `notes.js`) now lives in `../../packages/book-kit/assets/`;
  `build.mjs` here is a wrapper around the kit. Local extras (`btl.js`, `widgets/`, fonts) stay in `src/assets/`.
  Kit options are in `book.config.json` under `"kit"`. The kit's code and `STORY.md` affect every chapter: after
  changing them, rebuild and smoke-test the whole book.

## 2. Build and check (all must pass)
```sh
cd authentication-and-security
node build.mjs --out /tmp/btl-<slug> --only <slug>[,<slug2>]   # renders your chapters; fails on bad markup/links
python3 tools/prose.py <slug>                                    # style report: fix every line it prints
python3 tools/smoke.py /tmp/btl-<slug> <slug>                    # browser check: figures, questions, layout
```
For the whole book: `node build.mjs` then `python3 tools/smoke.py dist $(node -e "require('./src/outline.json').parts.flatMap(p=>p.chapters).forEach(c=>console.log(c.slug))")`. Then **look at your figures**: 
`python3 tools/shot.py /tmp/btl-<slug> <slug> /tmp/btl-<slug>-shots fig-a,fig-b` writes screenshots of the page top and
of each listed figure after three steps, in dark and light themes (create the shots folder first). Open them with the Read
tool and fix overlapping labels, labels that cross arrows or boxes, arrows that miss their boxes, and text outside the
drawing. Every figure must be checked this way at least once.

## 3. Chapter file skeleton
```html
<!--meta
{ "description": "One or two sentences for search engines (under 300 characters).",
  "lede": "Two to four sentences under the title: the problem this chapter solves and what the reader will be able to do.",
  "stage": "stage 3",
  "updated": "2026-10-20" }
-->

<h2 id="short-id">Section title in sentence case</h2>
<p>…</p>
… 6 to 10 h2 sections …

<div class="connects"><h4>Connects to</h4><ul><li><x-ref to="slug"></x-ref>: why it connects.</li></ul></div>

<section class="takeaways"><h2 id="takeaways">Key points</h2><ul><li>…</li></ul></section>

<section class="quiz"><h2 id="check">Check yourself</h2>
<details><summary>A question that needs reasoning, not recall?</summary><p>The answer with the reasoning.</p></details>
… 5 to 8 …
</section>

<section class="sources"><h2 id="sources">Sources and further reading</h2><ol>
  <li>IETF, <a href="https://www.rfc-editor.org/rfc/rfc9700">RFC 9700: Best Current Practice for OAuth 2.0 Security</a>, January 2025.</li>
</ol></section>
```
The build adds title, crumbs, pills, rail, pager, glossary and search. Do not write an `<h1>`.

## 4. Writing rules (enforced by `tools/prose.py`)
- American spelling. No em dash or en dash and no spaced hyphen as punctuation: use a colon, a comma, parentheses or a new sentence.
- Curly quotes in prose: “ ” and ’ (straight quotes only inside `<code>`/`<pre>` and attributes).
- Banned words: genuinely, honestly, straightforward, simply put, obviously, needless to say, leverage, utilize, delve, crucial, robust, seamless, in order to, very, really, basically, actually, just.
- Step captions in playable figures: 6 to 40 words each. Message chips: at most 28 characters.
- A term is wrapped in `<dfn>` once in the whole book, in its owner chapter (`STORY.md` §4). Elsewhere, link to the owner with `<x-ref to="slug">`.
- Plain, direct sentences. Explain from first principles, then go deep. The reader is an experienced engineer (6+ years, strong TypeScript), preparing for senior roles: do not explain what an HTTP request is; do explain every security property.
- Every major concept answers: what it is, the problem it solves, what came before, alternatives, trade-offs, limits and failure modes, when another approach is better, how it interacts with others, and how a senior engineer would defend the choice.
- Never present technologies as old and inferior versus new and superior. Show when the team keeps what it has.

## 5. Story
Each chapter opens with the WorkSphere situation that forces the topic (current state → observed behaviour → new requirement or incident → limitation), and major changes follow the ten-step causal sequence of the brief (§6): current state, observed behaviour, requirement, failure, alternatives including “keep the current design”, decision criteria, decision, flow before and after, consequences, when the choice would differ.
```html
<div class="dialogue">
<p data-who="Maya">Short, technically meaningful line.</p>
<p data-who="Nina">Another.</p>
<p class="aside">A stage direction, if needed.</p>
</div>
```
Use dialogue sparingly (one to three short exchanges per chapter). Decisions are recorded as a callout:
`<div class="note brief"><p><span class="label">ADR-007: Refresh token rotation.</span> Context… Decision… Consequences… Revisit when…</p></div>`

## 6. Labels on claims
Tag claims where the category matters (do not tag every sentence):
`<span class="claim req">Requirement</span>` (MUST/SHALL in a cited spec), `<span class="claim bp">Best practice</span>`,
`<span class="claim ctx">Context-dependent</span>`, `<span class="claim trade">Trade-off</span>`,
`<span class="claim impl">Implementation-specific</span>`, `<span class="claim emerging">Emerging</span>`.

## 7. Callouts and side notes (Fieldbook vocabulary)
```html
<div class="note pitfall"><p><span class="label">Common mistake.</span> … (misconceptions go here)</p></div>
<div class="note interview"><p><span class="label">In an interview.</span> A concise senior-level answer.</p></div>
<div class="note production"><p><span class="label">In production.</span> Operational detail.</p></div>
<div class="note brief"><p><span class="label">ADR-00N: Title.</span> …</p></div>
<aside class="sn"><b>Side note title</b><p>Skippable side knowledge.</p></aside>
```

## 8. Figures: every flow is playable
### 8.1 Protocol flows: the `x-seq` short form (preferred for any message sequence)
```html
<script type="text/x-seq" data-id="fig-pkce" data-title="Authorization Code with PKCE" data-caption="One sentence that says what to notice." data-scenes="ok=Normal flow|steal=Stolen code">
actors: Mobile app | System browser | id.worksphere.example | API
boundary: System browser
Mobile app -> System browser : open /authorize?…code_challenge @ authorize || The app creates a random code verifier, hashes it, and opens the authorization URL in the system browser. ## Verifier: in app memory; Code: none
[ok] id.worksphere.example --> System browser : 302 to redirect_uri?code=… @ code || … ## Code: issued, unused
& [ok] System browser -> Mobile app : https://app…/callback?code @ code
[steal] note id.worksphere.example : reject: verifier does not match {err} || …
</script>
```
- `actors:` left to right; append `*` to a data store (its messages draw in the store color).
- `boundary: X` draws a dashed trust boundary right of actor X.
- `A -> B : label` request (blue); `A --> B : label` response (dashed ink); `note A : label` a box on A's lifeline.
- `[ok steal]` scene ids the step belongs to (omit: all scenes). Each scene is drawn separately; the player has a scene switch. Use scenes for success vs error vs attack paths (required: include denied and error paths, not only success).
- `{err}` failure/attack color, `{ok}` success color, `{async}` asynchronous. Flags may go before or after `@ chip`.
- `@ chip` short text (≤ 28 chars) that travels along the arrow; needed when the label is longer than 28 characters.
- `|| caption` what the step means (6 to 40 words, may contain `<code>`). `## Key: value; Key2: value2` state shown under the player after that step (only changed values are highlighted). Use state to show what each party holds (cookie jar, session table, verifier, tokens).
- `& ` at the start: another message in the same step (they animate one after the other).
- Labels on arrows should fit the gap between the two actors (about 6.4 px per character). Keep them short; put detail in the caption.

### 8.2 Hand-drawn figures (architecture before/after, trust boundaries, token anatomy, timelines)
Write them in the Fieldbook diagram vocabulary and make them playable with `data-s` groups and `<ol class="steps">`:
```html
<figure class="fig wide" id="fig-arch-before-after">
<div class="frame">
<svg class="dg" viewBox="0 0 720 300" role="img" aria-labelledby="fig-arch-t fig-arch-d">
<title id="fig-arch-t">…</title>
<desc id="fig-arch-d">A full sentence description of the whole drawing.</desc>
<rect class="n sig" x="20" y="40" width="140" height="50" rx="6"/><text class="tb mid" x="90" y="62">Mobile app</text><text class="ts mid" x="90" y="79">public client</text>
<g data-s="1"><path class="e sig" d="M160 65H300"/><text class="ts mid" x="230" y="58">1. authorize</text></g>
<g data-s="2" data-packet="none"><rect class="n store" …/><text …>2. …</text></g>
</svg>
</div>
<ol class="steps">
  <li data-state="Tokens on device: none">Caption for step 1 (6–40 words).</li>
  <li data-msg="none">Caption for step 2.</li>
</ol>
<figcaption>What to notice.</figcaption>
</figure>
```
Classes: boxes `rect.n` with `sig|store|async|fault|sunk|ghost`; edges `path.e` with `sig|store|async|fault|dash|none|both` (arrowheads are automatic); group outlines `rect.grp`; text `text.tb` (bold), `.ts` (small), `.tl` (large), `.mid`/`.end` anchors, `.mono`. Colors carry meaning: sig = synchronous request path, store = data at rest, async = later/queued (dashed), fault = failure or attack. Scenes in hand-drawn figures, two ways: (1) side by side: wrap each scene's region in `<g data-scene="id">` and add `<ol class="steps" data-scene="id" data-label="Label">` per scene (the inactive one dims; see Fieldbook `authorization.html#fig-bola`); (2) swapped in the same place (before/after, attack/defended): add class `swap` to the figure, draw shared boxes outside the scene groups, put each scene's own drawing in `<g data-scene="id">`, and give every scene group except the first `class="alt"` (see `sessions.html#fig-store`). Number the steps of each scene from 1. Charts: give marks `data-tip="Title|line 2"` for values on hover.

Every figure: unique `id` starting `fig-`, a `<title>` and a full-sentence `<desc>`, a caption that says what to notice, and it must make sense with animation off (the steps list prints and shows without scripts).

## 9. Code
```html
<pre data-lang="ts" data-title="middleware/authenticate.ts" data-kind="flawed">
const id = Math.random().toString(36);   // ✗ predictable
</pre>
```
`data-lang`: ts, js, sql, sh, http. `data-kind`: `flawed` (intentionally wrong), `fixed`, `illustrative` (type-checks against the interfaces shown, not a library), `pseudo`, `runnable`, `config`, `trace` (HTTP trace with fictional values; use `data-lang="http"`). Mark the lines that matter with a `// ✗ why` or `// ✓ why` comment; they get tinted. Raw `<` and `>` are fine inside `<pre>`. For important patterns show: flawed version, why it is flawed, corrected version, assumptions, required configuration, and how to test. Use maintained libraries (for example `jose` for JWT/JWS/JWK in Node, the platform WebAuthn libraries); never a hand-written JWT verifier or crypto primitive for production. Name omitted production concerns.

## 10. Learning components (this book's additions)
Quick check (2–4 per chapter, placed after the idea they test) and prediction (at least 1, placed before the reveal):
```html
<div class="mcq" data-qid="oauth2-q1" data-answer="c">
<p class="mcq-q">Question?</p>
<ol class="mcq-opts">
<li data-key="a">Option.<span class="why">Why it is wrong (or right). Every option gets an explanation.</span></li>
<li data-key="b">…<span class="why">…</span></li>
<li data-key="c">…<span class="why">…</span></li>
<li data-key="d">…<span class="why">…</span></li>
</ol>
</div>
<div class="mcq predict" data-qid="oauth2-p1" data-answer="b"> … same inner markup … </div>
```
`data-qid` is unique across the book: `<slug>-q1`, `<slug>-p1`, … Vary the position of the right answer.

Design exercise (at least 1 per chapter; senior-level, from realistic WorkSphere constraints):
```html
<div class="exercise" data-best="c">
<h4>Short exercise title</h4>
<p>Requirements and constraints.</p>
<ol class="ex-options">
<li data-key="a">Option.<div class="ex-note">Security, complexity, operational burden, limits of this option.</div></li>
… at least two plausible options, usually three or four …
</ol>
<div class="ex-analysis">
<h5>Recommended: C</h5><p>Why, with the assumptions.</p>
<h5>When this changes</h5><p>…</p>
<h5>Common interview mistakes</h5><p>…</p>
<div class="note interview"><p><span class="label">In an interview.</span> “A concise answer the reader could say.”</p></div>
</div>
</div>
```
Decision tree (where a choice depends on a few questions):
```html
<div class="dtree">
<h4>Title</h4>
<script type="application/json">{"start":"a","nodes":{"a":{"q":"Question?","opts":[["Answer one","b"],["Answer two","r1"]]},"r1":{"r":"Result title","body":"<p>Recommendation, assumptions, what changes it.</p>"}}}</script>
<p class="dt-static">The same tree as one or two plain sentences, for readers without scripts.</p>
</div>
```

## 11. Calculators (optional, when a number decides a design)
Markup follows the Fieldbook widget (see `data-widget` blocks in Fieldbook chapters, for example `authentication.html`):
```html
<div class="widget" data-widget="refresh-load">
<h4>Title</h4><p>What it computes.</p>
<div class="controls"><label>Users <output data-for="users"></output><input type="number" name="users" value="200000" min="1" max="100000000"></label></div>
<dl class="results"><div><dt>Refreshes a second</dt><dd data-out="rps">…default value…</dd></div></dl>
<p class="verdict" data-out="verdict">…default text…</p>
</div>
```
Write its behavior in `src/assets/widgets/<slug>.js` as a self-contained IIFE (see `src/assets/widgets/sessions.js`). Use the shared helpers in `window.BOOK_HELPERS`: `val(root,name)`, `out(root,name,text)`, `bind(root,fn)` (runs fn now and on every input), `paper(root,w,h)` (redraws the widget's `svg.dg`; returns an element factory), `noPaper(root)`, `sig`, `compact`, `bytes`, `duration`, `r1`, `make`. The markup must already contain the numbers the script produces for the default inputs. Interactive labs (for example a JWT decoder over a fictional token, a PKCE generator using `crypto.subtle`, a cookie-attribute simulator) use the same `widget` box and may use buttons and selects; they must never ask for, transmit or store a real credential, and must say so.

## 12. Tables and comparisons
Comparisons are a core requirement: whenever concepts are confused or are alternatives, compare them directly (problem solved, in common, differences, internals, fits, does not fit, replace vs complement vs different layers, security, operations, performance, misconceptions, a realistic example of choosing each, conditions that change the recommendation). Use a concise table, then prose for the consequential differences. Do not compare things at different abstraction levels as if they competed (a format is not a protocol, a storage location is not a token type).

## 13. Attacks
Each attack the chapter owns gets: vulnerable assumption, preconditions and attacker capability, step-by-step non-destructive demonstration with fictional resources (usually an `x-seq` scene), impact, how to detect or test, preventive controls, detection and response, residual risk. Distinguish prevention from detection and response. Never imply one defence removes a whole class of threat.

## 14. Accuracy
- Verify protocol claims and every number that can change against primary sources (RFCs at rfc-editor.org, OpenID specs at openid.net, W3C, OWASP cheat sheets, NIST). Use WebSearch/WebFetch. Do not invent RFC numbers, requirements, quotes or dates. Status of drafts (OAuth 2.1, browser-based apps BCP) must be checked, not recalled.
- Say “checked October 2026” for volatile facts. Distinguish MUST from SHOULD from common practice.
- Fictional domains (`*.example`), users and credentials only.

## 15. Budget per chapter
4,500 to 7,500 words of prose; at least 3 figures, at least 2 of them playable, and every protocol flow the chapter owns as a playable `x-seq` with error/attack scenes; at least 1 full comparison table; at least 1 attack walkthrough or protocol trace with real HTTP (`data-kind="trace"`); at least 1 prediction; 2 to 4 quick checks; at least 1 design exercise; 5 to 8 check-yourself questions; key points; connects; 4 to 12 primary sources.
Tie-break when something must give: accuracy, then depth, then coverage, then interactivity, then polish.

## 16. Glossary detail
For every term you wrap in `<dfn>`, add an entry to `src/glossary/<slug>.json` (see `src/glossary/sessions.json`): the key is
the term exactly as written inside the `<dfn>`; `plain` is a one-sentence plain-language version; `example` is how it shows up
in WorkSphere; `related` lists other defined terms by name. The build puts these on the glossary page next to the defining sentence.
