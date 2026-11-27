/**
 * Chapter 10's recorded triage data: the tickets, the model's answers to them and
 * the labels a person wrote down.
 *
 * EXAMPLE: every ticket, every reply and every label here was written by hand for
 * this book. Nothing was captured from a live API and nothing here is a measurement
 * of a real model. The replies are the shape a structured-output API returns: one
 * JSON object with a label, a confidence and a reason.
 *
 * The same file feeds the lab (code/{ts,py}/labs/10 replays it offline), the
 * confusion-matrix playground and the chapter's figures, so the page and the code
 * can never disagree about the numbers.
 */
window.CH10_TICKETS = {
 "provenance": "EXAMPLE: author-written tickets, replies and labels, 2026-11-21. Not captured from a live API and not a measurement of a real model.",
 "positiveClass": "bug",
 "classes": ["bug", "feature-request", "question"],
 "tickets": [
  {
   "id": "T-001",
   "text": "The export button crashes when I pick a date range.",
   "label": "bug",
   "bugScore": 0.95,
   "reply": {
    "label": "bug",
    "confidence": 0.94,
    "reason": "A crash on a normal action is a defect in existing behaviour."
   }
  },
  {
   "id": "T-002",
   "text": "How do I add a teammate to my workspace?",
   "label": "question",
   "bugScore": 0.05,
   "reply": {
    "label": "question",
    "confidence": 0.91,
    "reason": "The sender asks how to do something; nothing is broken."
   }
  },
  {
   "id": "T-003",
   "text": "We would like the dashboard to show weekly totals.",
   "label": "feature-request",
   "bugScore": 0.04,
   "reply": {
    "label": "feature-request",
    "confidence": 0.88,
    "reason": "Nothing is broken; the sender wants behaviour that does not exist yet."
   }
  },
  {
   "id": "T-004",
   "text": "The dashboard shows weekly totals, which is great, but the CSV download times out after ten minutes.",
   "label": "bug",
   "bugScore": 0.72,
   "reply": {
    "label": "bug",
    "confidence": 0.62,
    "reason": "The wording asks for a feature, but it also reports a timeout in existing behaviour."
   }
  },
  {
   "id": "T-005",
   "text": "Can the API return fewer fields per request?",
   "label": "feature-request",
   "bugScore": 0.18,
   "reply": {
    "label": "feature-request",
    "confidence": 0.44,
    "reason": "It reads as a question, but the only way to answer it is to change the API."
   }
  },
  {
   "id": "T-006",
   "text": "Since the last release the search box returns nothing for names with an accent.",
   "label": "bug",
   "bugScore": 0.91,
   "reply": {
    "label": "bug",
    "confidence": 0.9,
    "reason": "A working feature stopped working after a release."
   }
  },
  {
   "id": "T-007",
   "text": "Where can I find the invoice for last month?",
   "label": "question",
   "bugScore": 0.03,
   "reply": {
    "label": "question",
    "confidence": 0.93,
    "reason": "The sender asks where something is; nothing is broken."
   }
  },
  {
   "id": "T-008",
   "text": "It would be nice to filter the ticket list by assignee.",
   "label": "feature-request",
   "bugScore": 0.06,
   "reply": {
    "label": "feature-request",
    "confidence": 0.83,
    "reason": "The sender asks for behaviour that does not exist yet."
   }
  },
  {
   "id": "T-009",
   "text": "The ticket list is empty even though there are three tickets in it.",
   "label": "bug",
   "bugScore": 0.38,
   "reply": {
    "label": "question",
    "confidence": 0.71,
    "reason": "The reply asks a question instead of naming a label."
   }
  },
  {
   "id": "T-010",
   "text": "Please add a dark mode.",
   "label": "feature-request",
   "bugScore": 0.05,
   "reply": {
    "label": "feature-request",
    "confidence": 0.86,
    "reason": "The sender asks for behaviour that does not exist yet."
   }
  },
  {
   "id": "T-011",
   "text": "The mobile app crashes on launch on my phone.",
   "label": "bug",
   "bugScore": 0.97,
   "reply": {
    "label": "bug",
    "confidence": 0.96,
    "reason": "A crash is a defect in existing behaviour."
   }
  },
  {
   "id": "T-012",
   "text": "Is there a way to export to CSV?",
   "label": "question",
   "bugScore": 0.22,
   "reply": {
    "label": "feature-request",
    "confidence": 0.38,
    "reason": "The reply reads the request as a missing feature."
   }
  }
 ]
};
