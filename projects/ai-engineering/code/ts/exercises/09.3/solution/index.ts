export type Reply = { text: string; evalCount: number; evalDurationNs: number };
export type Chat = (tag: string, prompt: string) => Promise<Reply>;
export type Case = { prompt: string; expect: string };
export type Row = { tag: string; accuracy: number; tokensPerSecond: number };

const blank = (value: unknown) =>
  typeof value !== "string" || value.trim() === "";

export async function benchmark(
  tags: string[],
  cases: Case[],
  chat: Chat,
): Promise<Row[]> {
  if (tags.length === 0 || tags.some(blank))
    throw new Error("tags must be nonblank strings");
  if (new Set(tags).size !== tags.length)
    throw new Error("tags must be unique");
  if (
    cases.length === 0 ||
    cases.some((c) => blank(c.prompt) || blank(c.expect))
  )
    throw new Error("every case needs a prompt and an expected answer");
  const rows: Row[] = [];
  for (const tag of tags) {
    let correct = 0;
    let tokens = 0;
    let nanoseconds = 0;
    for (const { prompt, expect } of cases) {
      const reply = await chat(tag, prompt);
      if (!Number.isInteger(reply.evalCount) || reply.evalCount < 0)
        throw new Error(`${tag}: evalCount must be a nonnegative integer`);
      if (!Number.isFinite(reply.evalDurationNs) || reply.evalDurationNs <= 0)
        throw new Error(`${tag}: evalDurationNs must be positive`);
      if (reply.text.toLowerCase().includes(expect.trim().toLowerCase()))
        correct += 1;
      tokens += reply.evalCount;
      nanoseconds += reply.evalDurationNs;
    }
    rows.push({
      tag,
      accuracy: correct / cases.length,
      tokensPerSecond: tokens / (nanoseconds / 1e9),
    });
  }
  return rows;
}
