/**
 * The recorded triage service for Lab 10. Do not edit it: the starter and the
 * solution hold identical copies, so the lab always replays the same data.
 *
 * The recordings live in `assets/data/chapter10-tickets.js`, the same file the
 * chapter's confusion-matrix playground reads, so the page and the lab can never
 * disagree about the data. They are EXAMPLE data: written by hand for this
 * book, not captured from a live API.
 *
 * Everything here is offline. There is no network call, no API key and no
 * provider: `classify` replays a recording.
 */
import { readFileSync } from "node:fs";

/** One labelled ticket: the text, the label a person wrote and the model's reply. */
export type Ticket = {
  /** The ticket's id, such as "T-001". */
  id: string;
  /** The ticket's text. */
  text: string;
  /** The label a person wrote down. This is the gold label; it never reaches a prompt. */
  label: string;
  /** The model's recorded answer. */
  reply: {
    /** The label the model gave. */
    label: string;
    /** How sure the model said it was, from 0 to 1. */
    confidence: number;
    /** Why the model chose that label. */
    reason: string;
  };
};

/** The structured answer the classifier returns. */
export type Classification = {
  /** The label the model gave. */
  label: string;
  /** How sure the model was, from 0 to 1. */
  confidence: number;
  /** Why the model chose that label. */
  reason: string;
};

type TicketFile = {
  provenance: string;
  positiveClass: string;
  classes: string[];
  tickets: Ticket[];
};

const FILE = new URL(
  "../../../../../assets/data/chapter10-tickets.js",
  import.meta.url,
);
const PREFIX = "window.CH10_TICKETS = ";

/** Read the recordings. The file is a classic script; strip the assignment to get JSON. */
export function loadTickets(): TicketFile {
  const source = readFileSync(FILE, "utf8").trim();
  const start = source.indexOf(PREFIX);
  if (start === -1 || !source.endsWith(";")) {
    throw new Error("chapter10-tickets.js has an unexpected shape");
  }
  return JSON.parse(source.slice(start + PREFIX.length, -1)) as TicketFile;
}

/** Every recorded ticket, in order. */
export const TICKETS: Ticket[] = loadTickets().tickets;

/** Where the recordings came from, so the lab can say it out loud. */
export const PROVENANCE: string = loadTickets().provenance;

/** The label the playground's confusion matrix treats as positive. */
export const POSITIVE_CLASS: string = loadTickets().positiveClass;

/** The labels this task can produce. */
export const CLASSES: string[] = loadTickets().classes;

/**
 * Classify one ticket, offline, from the recording.
 *
 * The ticket's text is looked up in the recordings. A ticket that is not in the
 * recordings is an error, not a guess: the lab must never invent an answer.
 */
export function classify(ticket: string): Classification {
  const found = TICKETS.find((entry) => entry.text === ticket);
  if (!found) {
    throw new Error(`no recording for that ticket: ${ticket}`);
  }
  return { ...found.reply };
}

/** Classify every recorded ticket, offline, in order. */
export function classifyAll(): {
  ticket: Ticket;
  prediction: Classification;
}[] {
  return TICKETS.map((ticket) => ({
    ticket,
    prediction: classify(ticket.text),
  }));
}

/**
 * Parse the text a structured-output API returns into its fields.
 *
 * A structured-output API returns one JSON object. This parser accepts exactly
 * that: an object with a string `label`, a number `confidence` and a string
 * `reason`. Anything else is an error, because a half-parsed answer is worse
 * than a loud one.
 */
export function parseStructuredOutput(text: string): Classification {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `the reply is not JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("the reply is not a JSON object");
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.label !== "string" || record.label.length === 0) {
    throw new Error("the reply has no label");
  }
  if (
    typeof record.confidence !== "number" ||
    !Number.isFinite(record.confidence)
  ) {
    throw new Error("the reply has no numeric confidence");
  }
  if (typeof record.reason !== "string") {
    throw new Error("the reply has no reason");
  }
  return {
    label: record.label,
    confidence: record.confidence,
    reason: record.reason,
  };
}
