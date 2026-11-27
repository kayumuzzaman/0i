export type ModelCard = {
  id: string;
  task: string | null;
  license: string | null;
  tags: string[];
  downloads: number;
  likes: number;
};
export type GetJson = (url: string) => Promise<unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function count(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error(`${name} must be a nonnegative integer`);
  return value;
}

export function parseModelCard(raw: unknown): ModelCard {
  if (!isRecord(raw)) throw new Error("model card must be a JSON object");
  if (typeof raw.id !== "string" || raw.id.trim() === "")
    throw new Error("id must be a nonblank string");
  if (raw.pipeline_tag !== undefined && typeof raw.pipeline_tag !== "string")
    throw new Error("pipeline_tag must be a string");
  const tags = raw.tags ?? [];
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string"))
    throw new Error("tags must be an array of strings");
  const license =
    isRecord(raw.cardData) && typeof raw.cardData.license === "string"
      ? raw.cardData.license
      : null;
  return {
    id: raw.id,
    task: raw.pipeline_tag ?? null,
    license,
    tags: [...(tags as string[])],
    downloads: count(raw.downloads, "downloads"),
    likes: count(raw.likes, "likes"),
  };
}

const PART = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export async function fetchModelCard(
  modelId: string,
  getJson: GetJson,
): Promise<ModelCard> {
  const parts = modelId.split("/");
  if (parts.length !== 2 || !parts.every((part) => PART.test(part)))
    throw new Error("model id must look like owner/name");
  return parseModelCard(
    await getJson(`https://huggingface.co/api/models/${modelId}`),
  );
}
