window.CH7_API = {
 "provenance": "Prices and cache rules: Claude prompt-caching documentation, checked 19 Nov 2026 (facts ch7-claude-cache-rules, ch7-claude-cache-prices, ch7-claude-cache-minimum). Token counts are EXAMPLE values.",
 "cache": {
  "model": "Claude Sonnet 5.5",
  "basePerMTok": 2.0,
  "writeMultiplier": 1.25,
  "readMultiplier": 0.05,
  "ttlMinutes": 5,
  "minimumTokens": 512
 },
 "segments": [
  {"id": "tools", "label": "Tool definitions", "tokens": 1200, "breakpointAfter": false},
  {"id": "system", "label": "System prompt", "tokens": 900, "breakpointAfter": true},
  {"id": "document", "label": "Reference document", "tokens": 6000, "breakpointAfter": true},
  {"id": "turns", "label": "Earlier turns", "tokens": 400, "breakpointAfter": true},
  {"id": "question", "label": "New question", "tokens": 60, "breakpointAfter": false}
 ],
 "edits": [
  {"id": "edit-tools", "label": "Change a tool description", "segment": "tools"},
  {"id": "edit-system", "label": "Edit the system prompt", "segment": "system"},
  {"id": "edit-date", "label": "Put today's date at the top of the system prompt", "segment": "system"},
  {"id": "edit-document", "label": "Swap the reference document", "segment": "document"},
  {"id": "edit-turns", "label": "Drop the oldest earlier turn", "segment": "turns"},
  {"id": "expired", "label": "More than 5 minutes since request 1", "segment": null}
 ]
};
