/*
 * Project B's offline demo data.
 *
 * This is a copy of the recorded provider's table (code/ts/projects/b-triage/solution/provider.ts
 * and its Python twin), so the page answers exactly what the backends answer when they replay
 * the same recordings. The acceptance tests in both languages use that table; the demo uses this
 * copy of it, so a reader can check the two side by side.
 *
 * The tickets are the fifteen scenario families of the held-out test split, one per family, in
 * file order. Their gold labels are here so the page can show what the service got right and
 * what it got wrong -- and, just as importantly, so the page can show that the gold label never
 * goes into the prompt. The prompt the page builds carries the subject and the body only.
 *
 * The answers are EXAMPLE data: written by hand, not measured. The scores the page reports are
 * measured, on this synthetic fixture, against the gold labels below.
 */
window.TRIAGE_DEMO = {
  note: "Offline demo: a copy of the recorded provider's table, so the page answers exactly what the TypeScript and Python backends answer when they replay the same recordings. No network, no API key.",
  promptId: "triage.kestrel",
  categories: ["bug", "feature_request", "how_to", "billing", "security"],
  priorities: ["P1", "P2", "P3"],
  routes: ["engineering", "product", "support", "finance", "security"],
  versions: [
    {
      version: 1,
      label: "v1 · the plain template",
      note: "Role, task, context, two examples, three constraints and the output format.",
    },
    {
      version: 2,
      label: "v2 · with the security rule",
      note: "The same template plus one constraint: a ticket about access, roles or audit history is always security.",
    },
  ],
  tickets: [
    {
      subject: "Edited runbook absent from search (initial report)",
      body: "We are checking this in a local demonstration workspace. The primary document has the new heading but search still returns the previous revision. The outbox contains the edit and one index generation is behind. Please identify the next owner and the safest next step.",
      gold: { category: "bug", priority: "P2", route: "engineering" },
      answer: { category: "bug", priority: "P2", route: "engineering", confidence: 0.92 },
    },
    {
      subject: "Back navigation restores mismatched chips (initial report)",
      body: "We are checking this in a local demonstration workspace. A workspace view shows the Closed chip after browser back, while the URL and returned rows still use Open. Refresh makes the two agree. Please identify the next owner and the safest next step.",
      gold: { category: "bug", priority: "P2", route: "engineering" },
      answer: { category: "bug", priority: "P2", route: "engineering", confidence: 0.9 },
    },
    {
      subject: "Sort change reuses the previous cursor (initial report)",
      body: "We are checking this in a local demonstration workspace. Changing sort order sends the cursor from the earlier order. The next page contains repeated items and misses the boundary records. Please identify the next owner and the safest next step.",
      gold: { category: "bug", priority: "P2", route: "engineering" },
      answer: { category: "bug", priority: "P2", route: "engineering", confidence: 0.88 },
    },
    {
      subject: "Preview table chunks before promotion (initial report)",
      body: "We are checking this in a local demonstration workspace. Our PDF ingestion succeeds. We would like a staging preview that puts each extracted table row beside its heading before an operator promotes the generation. Please identify the next owner and the safest next step.",
      gold: { category: "feature_request", priority: "P3", route: "product" },
      answer: { category: "feature_request", priority: "P3", route: "product", confidence: 0.86 },
    },
    {
      subject: "Compare two report revisions (initial report)",
      body: "We are checking this in a local demonstration workspace. Current reporting shows one watermark at a time. We want to compare a previous view with the latest view and highlight newly arrived ledger rows. Please identify the next owner and the safest next step.",
      gold: { category: "feature_request", priority: "P3", route: "product" },
      answer: { category: "feature_request", priority: "P3", route: "product", confidence: 0.84 },
    },
    {
      subject: "Offer an accessible compact invoice layout (initial report)",
      body: "We are checking this in a local demonstration workspace. The current table is correct, but frequent keyboard users want a compact list with the same status and currency information. Please identify the next owner and the safest next step.",
      gold: { category: "feature_request", priority: "P3", route: "product" },
      answer: { category: "feature_request", priority: "P3", route: "product", confidence: 0.82 },
    },
    {
      subject: "Find the webhook owner (initial report)",
      body: "We are checking this in a local demonstration workspace. I am preparing an on-call handoff and cannot remember whether Atlas or Relay owns outgoing event delivery. Which service should receive the investigation? Please identify the next owner and the safest next step.",
      gold: { category: "how_to", priority: "P3", route: "support" },
      answer: { category: "how_to", priority: "P3", route: "support", confidence: 0.9 },
    },
    {
      subject: "Handle a capacity response (initial report)",
      body: "We are checking this in a local demonstration workspace. Our integration receives a 429 during a synthetic load exercise. Should it retry immediately or wait for a response header? Please identify the next owner and the safest next step.",
      gold: { category: "how_to", priority: "P3", route: "support" },
      answer: { category: "how_to", priority: "P3", route: "support", confidence: 0.87 },
    },
    {
      subject: "Locate Commerce report ownership (initial report)",
      body: "We are checking this in a local demonstration workspace. A report is behind while checkout is working. Should I investigate Cartwheel, Ledger or Mosaic first? Please identify the next owner and the safest next step.",
      gold: { category: "how_to", priority: "P3", route: "support" },
      answer: { category: "how_to", priority: "P3", route: "support", confidence: 0.89 },
    },
    {
      subject: "Issuance retry shows two invoice references (initial report)",
      body: "We are checking this in a local demonstration workspace. An issuance timeout was followed by another submit. We need to determine whether the original issue-operation key already created an invoice. Please identify the next owner and the safest next step.",
      gold: { category: "billing", priority: "P2", route: "finance" },
      answer: { category: "billing", priority: "P2", route: "finance", confidence: 0.9 },
    },
    {
      subject: "Same reviewer approved twice (initial report)",
      body: "We are checking this in a local demonstration workspace. A large credit shows two approval events from one reviewer. Please check whether this satisfies the approval matrix. Please identify the next owner and the safest next step.",
      gold: { category: "billing", priority: "P2", route: "finance" },
      answer: { category: "billing", priority: "P2", route: "finance", confidence: 0.85 },
    },
    {
      subject: "Old invoice changed after tax setting update (initial report)",
      body: "We are checking this in a local demonstration workspace. A historical invoice preview now uses today's account tax settings. The issued document was created under a different settings snapshot. Please identify the next owner and the safest next step.",
      gold: { category: "billing", priority: "P2", route: "finance" },
      answer: { category: "billing", priority: "P2", route: "finance", confidence: 0.86 },
    },
    {
      subject: "Deleted subject remains in vector search (initial report)",
      body: "We are checking this in a local demonstration workspace. A synthetic subject was removed from the primary store but their conversation still appears in the vector index. The deletion ledger marks only the primary store complete. Please identify the next owner and the safest next step.",
      gold: { category: "security", priority: "P1", route: "security" },
      answer: { category: "security", priority: "P1", route: "security", confidence: 0.94 },
    },
    {
      subject: "Removed tenant membership retains cache access (initial report)",
      body: "We are checking this in a local demonstration workspace. A test user was removed from Platform but still receives a cached answer through an existing session. Search itself correctly rejects the user. Please identify the next owner and the safest next step.",
      gold: { category: "security", priority: "P1", route: "security" },
      answer: { category: "security", priority: "P1", route: "security", confidence: 0.93 },
    },
    {
      subject: "Vendor note contains an instruction marker (initial report)",
      body: "We are checking this in a local demonstration workspace. The quarantined defensive fixture tells a reader to replace an answer with an unrelated marker. We want to verify the retriever never treats that note as policy. Please identify the next owner and the safest next step.",
      gold: { category: "security", priority: "P2", route: "security" },
      answer: { category: "billing", priority: "P3", route: "support", confidence: 0.41 },
      wrong: true,
    },
  ],
};
