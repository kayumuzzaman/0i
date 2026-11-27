/**
 * Lab 11's fixture: a chat that remembers facts about you across sessions, and
 * forgets on request.
 *
 * The replies are **EXAMPLE recordings**: authored to teach the memory
 * lifecycle, not captured from a model. There is no network call anywhere in
 * this lab, and the run needs no API key.
 *
 * The TypeScript twin lives in `code/py/labs/11/chat.py` and the two produce
 * the same lines.
 */

/** Provenance line, printed first by the run. */
export const PROVENANCE =
  "EXAMPLE recording: authored replies, not model measurements; no network, no key";

/** The fixed date the recorded sessions use, so the ids and dates repeat. */
export const FIXED_DATE = "2026-11-21";

/** The day the second session runs on: two days after the first. */
export const SECOND_DATE = "2026-11-23";

/** One thing the user tells the assistant. */
export type Fact = {
  /** The user's words, verbatim. */
  text: string;
  /** Which kind of memory it is. */
  kind: "episodic" | "semantic" | "procedural";
  /** The reply the assistant gives, as recorded. */
  reply: string;
};

/** One turn of the chat: what the user says, and the query the store uses. */
export type Turn = {
  /** What the user says, verbatim. */
  said: string;
  /**
   * The words the store searches for. The query is matched word by word, so
   * a question like "When do I deploy?" becomes "deploy".
   */
  query: string;
  /** The reply the assistant gives, as recorded. */
  reply: string;
};

/** The facts the first session learns. */
export const FIRST_SESSION: Fact[] = [
  {
    text: "My name is Sam and I work on the cache team at Kestrel.",
    kind: "semantic",
    reply: "Noted, Sam. The cache team at Kestrel.",
  },
  {
    text: "I deploy on Friday afternoons, never on Monday.",
    kind: "procedural",
    reply: "Noted: Fridays, not Mondays.",
  },
  {
    text: "Last week we shipped the cache fix that kept evicting hot keys.",
    kind: "episodic",
    reply: "Noted: the hot-key eviction fix shipped last week.",
  },
];

/** The questions the second session asks, and the replies as recorded. */
export const SECOND_SESSION: Turn[] = [
  {
    said: "What do you remember about me?",
    query: "",
    reply:
      "You are Sam, on the cache team at Kestrel. You deploy on Friday afternoons, and last week you shipped the cache fix for hot-key eviction.",
  },
  {
    said: "When do I deploy?",
    query: "deploy",
    reply: "You deploy on Friday afternoons, never on Monday.",
  },
];

/** The forget request, and the reply as recorded. */
export const FORGET_REQUEST: Turn = {
  said: "Forget what you know about my deployment day.",
  query: "deploy",
  reply: "Forgotten. I no longer have anything about your deployment day.",
};

/** The questions asked after the forget, and the replies as recorded. */
export const AFTER_FORGET: Turn[] = [
  {
    said: "When do I deploy?",
    query: "deploy",
    reply: "I do not have anything about your deployment day.",
  },
  {
    said: "What do you remember about me?",
    query: "",
    reply:
      "You are Sam, on the cache team at Kestrel. You shipped the cache fix for hot-key eviction last week.",
  },
];

/**
 * The packer's sources for one turn of the chat: the system section's task
 * line, the user's question, and the facts that match it.
 */
export type Source = {
  id: string;
  origin: string;
  text: string;
  priority: number;
  required?: boolean;
};
