window.CH11_CONTEXT = {
  "provenance": "EXAMPLE sources and token counts, authored to teach the packer. Token counts use the shared rule ceil(utf8 bytes / 4), so a reader can check them by hand.",
  "systemRole": "You are a careful assistant.",
  "systemTask": "Answer using only the context below, and say when the context is not enough.",
  "sources": [
    {"id": "question", "origin": "user", "label": "The user's question", "text": "When does the cache fix ship?", "priority": 100, "required": true},
    {"id": "profile", "origin": "profile", "label": "User profile", "text": "The user's name is Sam.", "priority": 10},
    {"id": "history", "origin": "history", "label": "Earlier turns", "text": "Sam asked about the deployment last week.", "priority": 5},
    {"id": "doc", "origin": "retrieval", "label": "Retrieved document", "text": "Release notes: the cache fix ships on Friday.", "priority": 1},
    {"id": "tool", "origin": "tool", "label": "Tool result", "text": "Deploy log: the cache service restarted twice and came back healthy.", "priority": 8}
  ]
};
