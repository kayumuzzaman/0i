export type Completion = { text: string; reason: string };
export type Answer = { answer: string; sources: string[] };
export type Complete = (maxOutput: number) => Promise<Completion>;

export function parseAnswer(text: string): Answer {
  const value: unknown = JSON.parse(text);
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("schema");
  const item = value as Record<string, unknown>;
  if (
    Object.keys(item).sort().join(",") !== "answer,sources" ||
    typeof item.answer !== "string" ||
    !item.answer.trim() ||
    !Array.isArray(item.sources) ||
    item.sources.length === 0 ||
    !item.sources.every(
      (s: unknown) => typeof s === "string" && s.trim().length > 0,
    )
  ) {
    throw new Error("schema");
  }
  return { answer: item.answer, sources: item.sources as string[] };
}

/** Regenerate from the original prompt once; never append or invent missing JSON. */
export async function recover(
  complete: Complete,
  initial: number,
  ceiling: number,
): Promise<Answer> {
  if (
    ![initial, ceiling].every((n) => Number.isSafeInteger(n) && n > 0) ||
    initial > ceiling
  ) {
    throw new Error("invalid budget");
  }
  let limit = initial;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await complete(limit);
    if (response.reason === "stop") return parseAnswer(response.text);
    if (response.reason !== "length")
      throw new Error(`not complete: ${response.reason}`);
    if (attempt === 1 || limit === ceiling)
      throw new Error("truncated: budget exhausted");
    limit = Math.min(limit * 2, ceiling);
  }
  throw new Error("unreachable");
}
