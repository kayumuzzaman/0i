/**
 * Chapter 10's prompt builder playground: the parts of a prompt, the price it
 * costs and the section-by-section token counts.
 *
 * EXAMPLE: the parts below are the book's worked example, written by hand. The
 * token count comes from the shared builder's rule (ceil of UTF-8 bytes over
 * four), the same rule code/{ts,py}/shared/prompts/ uses, so the playground and
 * the two language tracks quote one number.
 *
 * The price is Claude Sonnet 5.5's documented input price, checked 21 Nov 2026
 * (fact ch10-claude-sonnet-input-price). It is a price per million input tokens.
 */
window.CH10_PROMPT_BUILDER = {
 "provenance": "EXAMPLE: author-written prompt parts, 2026-11-21. Token counts come from the shared builder's bytes-over-four rule; the price is Claude Sonnet 5.5's documented input price, checked 21 Nov 2026 (fact ch10-claude-sonnet-input-price).",
 "pricePerMillionTokens": 2.0,
 "priceModel": "Claude Sonnet 5.5",
 "parts": {
  "role": "You are the triage assistant for Kestrel, a ticketing system.",
  "task": "Read the ticket and return one label: bug, question or feature-request.",
  "context": "A bug is something that used to work and no longer does. A question asks how to do something. A feature request asks for behaviour that does not exist yet.",
  "examples": [
   {
    "input": "The export button crashes when I pick a date range.",
    "output": "bug",
    "note": "a crash on a working action"
   },
   {
    "input": "How do I add a teammate?",
    "output": "question",
    "note": "asks how, nothing broken"
   }
  ],
  "constraints": [
   "Return one label and nothing else.",
   "Return JSON with the keys label, confidence and reason.",
   "If the ticket is ambiguous, pick the label for what the sender is asking for."
  ],
  "outputFormat": "{\"label\": \"bug\" | \"question\" | \"feature-request\", \"confidence\": 0.0, \"reason\": \"one sentence\"}"
 }
};
