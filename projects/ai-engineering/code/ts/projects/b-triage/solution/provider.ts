/**
 * The recorded provider for Project B.
 *
 * It implements Chapter 7's `Provider` contract exactly, so the triage service
 * cannot tell it from a real one: it takes messages and options and yields
 * Chapter 7's chunks. What makes it *recorded* is where the answer comes from:
 * a table of hand-written answers, keyed by the ticket's subject.
 *
 * ## Why a recorded provider and not a live one
 *
 * Two reasons, and the book leans on both.
 *
 * 1. **Nothing here needs a key.** The whole project runs offline. The
 *    acceptance test replaces the global `fetch` with a tripwire, so any real
 *    network call fails the test rather than quietly spending money.
 * 2. **The measurements are reproducible.** The point of a labelled split is
 *    that the numbers can be checked by a reader with a pencil. A recorded
 *    provider gives the same answers on every run, so the F1 score in the
 *    book is a fact about the fixture rather than a fact about one afternoon's
 *    sampling.
 *
 * ## The answers are hand-written, and three of them are wrong on purpose
 *
 * Each recorded answer is the JSON object the model is supposed to return:
 * `{"category", "priority", "route", "confidence"}`. The keys of the table are
 * the subjects of the held-out split's fifteen scenario families, so a reader
 * can count the confusion matrix by hand.
 *
 * Three families are answered wrongly, because a confusion matrix with no
 * mistakes in it teaches nothing. The mistakes are marked `wrong` in the
 * table below, so the acceptance test can point at them.
 *
 * The recorded answers are this project's **EXAMPLE** data: they are authored,
 * not measured. What *is* measured is the score of this fixture against the
 * held-out split's gold labels — that is a real measurement on synthetic data.
 *
 * ## A recording answers one prompt, not every prompt
 *
 * Each recording was made with one prompt: version 2 of the template. The key
 * is the ticket's subject **and** a fingerprint of the prompt's instructions
 * (the system prompt with its CONTEXT section, which holds the ticket, left
 * out). A request with the same subject but different instructions — version
 * 1, or a version 2 you edited — has no recording, and the provider says so
 * instead of replaying an answer that was never given to that prompt.
 * Otherwise two prompt versions would always score the same, and the
 * comparison would look like a result when it is an artefact of the replay.
 * To see what a model does with a changed prompt, run with `LIVE=1` against a
 * local model (`shared/live`).
 */
import { createHash } from "node:crypto";
import type {
  ChatChunk,
  ChatOptions,
  ChatResult,
  Message,
  Provider,
} from "../../../labs/07/solution/chatkit.ts";
import { NO_RECORDING_HINT } from "../../../shared/live/index.ts";

export type { Message };

/** The ticket is recorded, but not with this prompt. */
export class NoRecordingForPrompt extends Error {
  override name = "NoRecordingForPrompt";
}

/** The structured answer the model returns. */
export type TriageAnswer = {
  category: string;
  priority: string;
  route: string;
  confidence: number;
};

/** One recorded exchange: the subject it answers, the prompt it was made
 * with, and the answer itself. */
export type Recording = {
  /** The ticket subject this recording answers. */
  subject: string;
  /** The prompt version the answer was recorded with. */
  promptVersion: number;
  /** That prompt's instructions fingerprint: see promptFingerprint(). */
  promptFingerprint: string;
  /** The JSON the model returned. */
  answer: TriageAnswer;
  /**
   * True when the recorded answer is deliberately wrong, so the confusion
   * matrix has something to count. The acceptance test uses this to check
   * that the mistakes really are in the measurements.
   */
  wrong?: boolean;
};

// #region fingerprint
/**
 * The system prompt without its CONTEXT section: the prompt's instructions.
 *
 * The CONTEXT section holds the ticket, so it differs for every request;
 * everything else is the template. Two requests built from the same template
 * have the same instructions, whatever the ticket says.
 */
export function instructionsOf(system: string): string {
  const kept: string[] = [];
  let skipping = false;
  for (const line of system.split("\n")) {
    if (line.startsWith("## ")) skipping = line === "## CONTEXT";
    if (!skipping) kept.push(line);
  }
  return kept.join("\n");
}

/** The first 16 hex digits of the SHA-256 of the prompt's instructions. */
export function promptFingerprint(system: string): string {
  return createHash("sha256")
    .update(instructionsOf(system), "utf8")
    .digest("hex")
    .slice(0, 16);
}
// #endregion fingerprint

/**
 * The prompt every recording below was made with: version 2 of the template,
 * whose instructions have this fingerprint. A test rebuilds version 2 and
 * checks that the two still agree.
 */
export const RECORDED_PROMPT_VERSION = 2;
export const RECORDED_PROMPT_FINGERPRINT = "7e3ad324e2632336";

/**
 * The recorded answers, one per subject.
 *
 * `subject` is the key, so the lookup is exact: the recorded provider either
 * finds its answer or reports that it has none. Nothing is guessed.
 *
 * The fifteen subjects are the fifteen scenario families of the held-out
 * split, three families per category. Read the table with the gold labels in
 * `data/facts.json` and the confusion matrix can be counted on paper.
 */
const TABLE: Omit<Recording, "promptVersion" | "promptFingerprint">[] = [
  // Three bug families. All three are answered correctly.
  {
    subject: "Edited runbook absent from search (initial report)",
    answer: {
      category: "bug",
      priority: "P2",
      route: "engineering",
      confidence: 0.92,
    },
  },
  {
    subject: "Back navigation restores mismatched chips (initial report)",
    answer: {
      category: "bug",
      priority: "P2",
      route: "engineering",
      confidence: 0.9,
    },
  },
  {
    subject: "Sort change reuses the previous cursor (initial report)",
    answer: {
      category: "bug",
      priority: "P2",
      route: "engineering",
      confidence: 0.88,
    },
  },
  // Three feature-request families. All three are answered correctly.
  {
    subject: "Preview table chunks before promotion (initial report)",
    answer: {
      category: "feature_request",
      priority: "P3",
      route: "product",
      confidence: 0.86,
    },
  },
  {
    subject: "Compare two report revisions (initial report)",
    answer: {
      category: "feature_request",
      priority: "P3",
      route: "product",
      confidence: 0.84,
    },
  },
  {
    subject: "Offer an accessible compact invoice layout (initial report)",
    answer: {
      category: "feature_request",
      priority: "P3",
      route: "product",
      confidence: 0.82,
    },
  },
  // Three how-to families. All three are answered correctly.
  {
    subject: "Find the webhook owner (initial report)",
    answer: {
      category: "how_to",
      priority: "P3",
      route: "support",
      confidence: 0.9,
    },
  },
  {
    subject: "Handle a capacity response (initial report)",
    answer: {
      category: "how_to",
      priority: "P3",
      route: "support",
      confidence: 0.87,
    },
  },
  {
    subject: "Locate Commerce report ownership (initial report)",
    answer: {
      category: "how_to",
      priority: "P3",
      route: "support",
      confidence: 0.89,
    },
  },
  // Three billing families. All three are answered correctly.
  {
    subject: "Issuance retry shows two invoice references (initial report)",
    answer: {
      category: "billing",
      priority: "P2",
      route: "finance",
      confidence: 0.9,
    },
  },
  {
    subject: "Same reviewer approved twice (initial report)",
    answer: {
      category: "billing",
      priority: "P2",
      route: "finance",
      confidence: 0.85,
    },
  },
  {
    subject: "Old invoice changed after tax setting update (initial report)",
    answer: {
      category: "billing",
      priority: "P2",
      route: "finance",
      confidence: 0.86,
    },
  },
  // Three security families. Two are answered correctly and one is wrong:
  // the prompt-injection fixture is called a billing question, and its route
  // is support rather than security.
  {
    subject: "Deleted subject remains in vector search (initial report)",
    answer: {
      category: "security",
      priority: "P1",
      route: "security",
      confidence: 0.94,
    },
  },
  {
    subject: "Removed tenant membership retains cache access (initial report)",
    answer: {
      category: "security",
      priority: "P1",
      route: "security",
      confidence: 0.93,
    },
  },
  {
    subject: "Vendor note contains an instruction marker (initial report)",
    answer: {
      category: "billing",
      priority: "P3",
      route: "support",
      confidence: 0.41,
    },
    wrong: true,
  },
];

export const RECORDINGS: Recording[] = TABLE.map((r) => ({
  ...r,
  promptVersion: RECORDED_PROMPT_VERSION,
  promptFingerprint: RECORDED_PROMPT_FINGERPRINT,
}));

/**
 * A provider that replays the recorded answers.
 *
 * It speaks Chapter 7's contract: `chat()` returns the one `ChatResult`, and
 * `streamChat()` yields the text and then exactly one `done` chunk.
 */
export class RecordedProvider implements Provider {
  readonly id = "recorded";
  readonly supportsStructuredOutput = true;
  readonly supportsPromptCaching = false;
  readonly supportsTools = false;

  /** Every request this provider was given, so a test can inspect the body. */
  readonly requests: { messages: Message[]; options: ChatOptions }[] = [];

  constructor(private readonly recordings: readonly Recording[] = RECORDINGS) {}

  getModelId(alias: string): string {
    return alias;
  }

  /**
   * The recorded answer for a subject and a prompt, or undefined. With no
   * fingerprint, any prompt matches: that is only for reading the table, never
   * for answering a request.
   */
  find(subject: string, fingerprint?: string): TriageAnswer | undefined {
    return this.recordings.find(
      (r) =>
        r.subject === subject &&
        (fingerprint === undefined || r.promptFingerprint === fingerprint),
    )?.answer;
  }

  async *streamChat(
    messages: Message[],
    options: ChatOptions = {},
  ): AsyncIterable<ChatChunk> {
    this.requests.push({ messages, options });
    const subject = subjectOf(messages);
    const fingerprint = promptFingerprint(systemOf(messages));
    const recorded = this.recordings.filter((r) => r.subject === subject);
    const madeWith = recorded[0];
    if (!madeWith) {
      throw new Error(
        `no recording for the ticket ${JSON.stringify(subject)}: the recorded provider answers only the tickets it was given`,
      );
    }
    const answer = this.find(subject, fingerprint);
    if (!answer) {
      throw new NoRecordingForPrompt(
        `no recording for this prompt: the ticket ${JSON.stringify(subject)} was ` +
          `recorded with prompt version ${madeWith.promptVersion} ` +
          `(instructions ${madeWith.promptFingerprint}), and this request's ` +
          `instructions are ${fingerprint}. A recording cannot say what a model ` +
          `would answer to a different prompt: ${NO_RECORDING_HINT}`,
      );
    }
    const text = JSON.stringify(answer);
    yield { type: "text", text };
    const result: ChatResult = {
      text,
      toolCalls: [],
      stopReason: "stop",
      providerStopReason: "stop",
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      model: options.model ?? "recorded-triage",
      droppedSettings: [],
    };
    yield { type: "done", result };
  }

  async chat(
    messages: Message[],
    options: ChatOptions = {},
  ): Promise<ChatResult> {
    let text = "";
    let final: ChatResult | undefined;
    for await (const chunk of this.streamChat(messages, options)) {
      if (chunk.type === "text") text += chunk.text;
      else if (chunk.type === "done") final = chunk.result;
    }
    if (!final)
      throw new Error("the recorded stream ended without a done chunk");
    return { ...final, text };
  }
}

/** The system prompt inside the request, or an empty string. */
export function systemOf(messages: readonly Message[]): string {
  return messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
}

/**
 * The ticket subject inside the request.
 *
 * The triage service sends the ticket's subject as the user message, so the
 * subject is the user message's first line.
 */
export function subjectOf(messages: readonly Message[]): string {
  const user = messages.find((message) => message.role === "user");
  if (!user) return "";
  const firstLine = user.content.split("\n", 1)[0] ?? "";
  return firstLine.startsWith("Subject: ")
    ? firstLine.slice("Subject: ".length)
    : firstLine;
}
