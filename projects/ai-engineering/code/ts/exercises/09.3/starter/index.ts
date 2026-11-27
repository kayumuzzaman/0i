export type Reply = { text: string; evalCount: number; evalDurationNs: number };
/** Ask one model tag one prompt. Against Ollama this is POST /api/chat; offline it is a fake. */
export type Chat = (tag: string, prompt: string) => Promise<Reply>;
export type Case = { prompt: string; expect: string };
export type Row = { tag: string; accuracy: number; tokensPerSecond: number };

/**
 * Compare several quantisations of one model (the tags) on the same prompts.
 *
 *  - Validate before any call: `tags` is nonempty, every tag is a nonblank string, no tag repeats;
 *    `cases` is nonempty and every prompt and expect is a nonblank string. Otherwise throw an Error.
 *  - Go through the tags in the order given and, for each tag, the cases in the order given, one call at
 *    a time (never concurrently). Call `chat(tag, prompt)`.
 *  - A reply is correct when its text, lower-cased, contains `expect` after trimming and lower-casing it.
 *  - Per tag, return `accuracy` = correct replies / number of cases (0 to 1) and
 *    `tokensPerSecond` = total evalCount / (total evalDurationNs / 1e9) over that tag's replies.
 *  - A reply whose evalCount is not a nonnegative integer, or whose evalDurationNs is not a positive
 *    finite number, throws an Error whose message contains the tag.
 *  - An error from `chat` propagates unchanged and no later call is made.
 *  - Return one row per tag, in the order given.
 */
export async function benchmark(
  tags: string[],
  cases: Case[],
  chat: Chat,
): Promise<Row[]> {
  void [tags, cases, chat];
  throw new Error("Implement exercise 09.3 benchmark");
}
