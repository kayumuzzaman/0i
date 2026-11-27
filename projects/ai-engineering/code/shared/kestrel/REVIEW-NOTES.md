# Review of the previously unreviewed `--mode full` generator

This is the Step 1 record required by the M4 plan: what the inherited
`tools/kestrel.py --mode full` generator got right, and what it got wrong,
written **before** it was changed. Nothing here is a claim about model
performance; every number in the corpus is an invented fixture.

The inherited generator was labelled `UNREVIEWED M4-sized generator` in the
module docstring and `milestone_status: "unreviewed_not_M4_complete"` in the
manifest. It is now reviewed and promoted; this file is the ledger of that
review.

## What it got right

1. **The right corpus shape.** 40 documents, 60 issues, 2,000 tickets,
   100 questions, 100 traces and a 100,000-ticket backlog generator, matching
   spec §9 in size.
2. **Deny-by-default authorization.** `can_read()` requires the same tenant and
   one matching known group. Empty groups, unknown groups, a missing identity
   and a cross-tenant reader all deny. There is no global administrator.
3. **The family is the split unit.** Each of the 100 authored scenario families
   keeps all 20 of its paraphrases, threads and cohort swaps in one split, so a
   randomly permuted row split would leak. The inherited generator already
   stratified by category 14/3/3 families.
4. **Counterfactual pairs were already correct.** Each pair carries an
   identical model input with two different synthetic cohorts, which is the
   right shape for a counterfactual-invariance bias check.
5. **`ticket_input()` is a real safe projection.** It returns only `subject`
   and `body`. No label, split, family or cohort metadata reaches the input.
6. **Questions cite real documents.** All 100 questions cite documents that
   exist, and each citation is readable by the question's own user. The 22
   multi-document questions carry the evidence quote for every cited document.
7. **The injection fixture is inert and quarantined.** `KES-DOC-025` is marked
   `fixture_kind: inert_prompt_injection`, is `default_retrievable: false`, and
   its attack string is quoted source data rather than an instruction.
8. **Determinism.** No wall-clock timestamps, no global RNG and no `hash()`.
   The seed is namespaced into every digest, so a given `(version, seed)` always
   produces the same bytes.
9. **PDFs are born-digital and parser-checkable.** Six text PDFs with no
   scripts, links, dates or external fonts, and a canonical-text contract that
   a parser can be compared against.
10. **The incidents CSV has an explicit contract.** A fixed, ordered column
    list, strict integer and boolean decoding, no nulls, and LF endings.

## What it got wrong

1. **It did not run at all.** `generate --mode full` raised
    `Generated fixtures failed validation: 'canarie'`. The collection-to-kind
    map was derived with `name[:-1]`, which turns `canaries` into `canarie`.
    The kind is `canary`. The mode had never been validated end to end, so
    every other claim below was untested.
2. **Almost no file carried the synthetic-fiction notice.** Only the document
    bodies did. `tickets.jsonl`, `questions.jsonl`, `conversations.jsonl`,
    `traces.jsonl`, `acl_cases.jsonl`, `canaries.jsonl`, `artifacts.jsonl`,
    `audio_prompts.jsonl`, `incidents.csv`, `tenants.jsonl`, `users.jsonl` and
    `issues.jsonl` carried no notice at all. Spec §9 and the M4 constraints
    require every generated file to say it is fiction.
3. **There were no audio clips.** `audio_prompts` was three rows with
    `status: "script_only_no_audio"` — a script, not a clip. Spec §9 asks for
    "short audio clips of questions".
4. **There were only three UI mockups.** Spec §9 asks for "made-up UI
    screenshots of bugs"; three SVGs covering three issues is thin for a corpus
    with 60 issues, and the manifest itself listed this as a limitation.
5. **The manifest did not say where the planted faults were.** `traces.jsonl`
    carried a `fault` field and `incidents.csv` carried `planted_anomaly`, but
    the manifest had no fault map. The M4 check "the planted faults are present
    exactly where the manifest says" was therefore uncheckable.
6. **None of the M4 semantic checks existed.** There was no check that gold
    labels stay out of a model input, that every document has at least one
    reader group, that a question's cited document exists, or that a family
    never appears in two splits. The generic schema and foreign-key checks
    were a good base but did not cover any of these.
7. **The group attributes were thin.** `group_attributes` had exactly two
    dimensions (`synthetic_cohort`, `channel`) plus a note. The M4 task asks
    for group attributes *for the bias tests*, and a bias test needs more than
    a cohort swap to group on.
8. **The full mode could not be checked in place.** `write_dataset()` refused
    to write the full mode into `code/shared/kestrel`, and `check --mode full`
    needed an `--output` directory that did not exist in the repository. There
    was no committed full fixture set for a reader or a downstream task to use.
9. **`make seed-check` did not check the full mode.** It only ran
    `check --mode starter`.
10. **The manifest's own status strings were stale.** `milestone_status` said
    `unreviewed_not_M4_complete` and `reviews.full_dataset` said
    `unreviewed_not_M4_complete` — a self-description that was still true of
    the generator, but not of the reviewed deliverable.
11. **The full-mode limitations list was accurate but incomplete.** It did not
    say that the corpus carries no audio clips, that the UI images are three
    mockups, or that the tickets are 100 controlled families rather than 2,000
    independent reports. The last of those was present; the first two were
    only implied by the missing files.
12. **Only 24 of the 60 issues had incidents.** That is defensible (not every
    issue is an incident), but it was undocumented, so a reader could not tell
    whether the gap was deliberate.

## What this review changed

| # | Change |
|---|---|
| 1 | The collection-to-kind map is explicit, not derived from a plural by string surgery. `canaries` maps to `canary`. |
| 2 | Every generated file carries the synthetic-fiction notice: as a first-line comment in the JSONL collections, as a `#` comment line in the CSV, in a `notice` field in the manifest and the schema, in the Markdown front matter, in the PDF body, in the SVG text and in a `LIST/INFO` chunk inside each binary WAV clip. |
| 3 | Twelve short WAV clips are generated offline from the authored question text (a deterministic tone, no speech synthesis), each with the script kept beside it. |
| 4 | The UI mockups cover every issue that has a screenshot-worthy symptom: 16 constructed SVG mockups, each tied to a real issue and carrying the same defect text as that issue. |
| 5 | The manifest gains a `planted_faults` map naming the exact trace ids and incident ids that carry a fault, and the check verifies the map against the data. |
| 6 | The full-mode checks now cover: gold labels absent from every model input, at least one reader group on every document, every question citing an existing document, no family in two splits, and the planted-fault map matching the data. |
| 7 | `group_attributes` gains the dimensions a bias test groups on: cohort, channel, language, priority band, tenant and label family, each with the note that these are artificial test groups. |
| 8 | The full fixture set is committed under `code/shared/kestrel/full/`, so `check --mode full` runs against committed bytes. |
| 9 | `make seed-check` checks the starter and the full mode. |
| 10 | The manifest status strings now say the full mode is reviewed and delivered. |
| 11 | The limitations list states the audio and mockup situation plainly. |
| 12 | The manifest records that 24 of the 60 issues have incidents, and why. |

## Rulings

- **Ruling 1 — the split unit is the family, and the family is the only
  permitted unit.** A row-level split would put paraphrases of the same
  scenario on both sides of the boundary. The check fails if any family
  appears in more than one split.
- **Ruling 2 — the audio clips are tones, not speech.** The corpus must be
  reproducible offline with no model and no network, so a clip is a
  deterministic tone whose length and metadata are derived from the authored
  question text. The manifest and the limitations say so. The clips exist to
  exercise a file-format and transcript-plumbing path, not to be transcribed.
- **Ruling 3 — the synthetic notice is machine-checkable.** Each JSONL
  collection's first line is a `#` comment naming the notice; the CSV's first
  line is a `#` comment; the check fails if a notice is missing or if the
  notice text drifts from `SYNTHETIC_NOTICE`.
- **Ruling 4 — a "screenshot" stays a constructed mockup.** A raster capture of
  a running application is not reproducible offline and would risk looking
  real. The mockups stay SVG, say so in their `<title>` and `<desc>`, and the
  artifact records carry `is_real_capture: false`.
- **Ruling 5 — the injection fixture stays out of default retrieval.** It is
  excluded from the default filter and only reachable when a test explicitly
  opts it in, exactly as the document's own text instructs.
- **Ruling 6 — "no gold label in the model input" is a structural check, not a
  word match.** The first version of the check rejected every ticket whose body
  contained its own category name as a bare word. That is a false positive:
  "Please check the billing boundary" is a finance ticket's own prose, and
  "security" and "bug" occur in ordinary sentences too. The check now does two
  things: it verifies that `ticket_input()` projects exactly `subject` and
  `body`, so no label, split, family or cohort can ride along; and it rejects
  the two label-shaped names (`feature_request`, `how_to`) that cannot occur in
  English prose. A bare-word match on `billing` or `security` is not evidence
  of a leak and is not treated as one.
