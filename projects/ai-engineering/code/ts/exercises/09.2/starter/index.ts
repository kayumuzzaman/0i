export type ModelCard = {
  id: string;
  task: string | null;
  license: string | null;
  tags: string[];
  downloads: number;
  likes: number;
};
export type GetJson = (url: string) => Promise<unknown>;

/**
 * Turn the JSON the Hugging Face Hub returns for one model into a ModelCard. Treat it as untrusted.
 *  - `raw` must be a plain object (not null, not an array): else throw an Error.
 *  - `id` must be a nonblank string: else throw.
 *  - `pipeline_tag` is the task: a string, or absent (task null). Any other type: throw.
 *  - `tags` is an array of strings, or absent (an empty array). Anything else: throw. Return a copy.
 *  - `downloads` and `likes` must each be a nonnegative safe integer: else throw.
 *  - `cardData` is optional; when it is a plain object with a string `license`, that is the licence,
 *    otherwise the licence is null.
 */
export function parseModelCard(raw: unknown): ModelCard {
  void raw;
  throw new Error("Implement exercise 09.2 parseModelCard");
}

/**
 * Fetch and parse the card for `modelId` ("owner/name").
 *  - Each of the two parts must match /^[A-Za-z0-9][A-Za-z0-9._-]*$/ and there must be exactly one slash;
 *    otherwise throw an Error BEFORE calling `getJson`.
 *  - Call `getJson` once, with exactly `https://huggingface.co/api/models/${modelId}`, and parse the result.
 *  - An error from `getJson` propagates unchanged.
 */
export async function fetchModelCard(
  modelId: string,
  getJson: GetJson,
): Promise<ModelCard> {
  void [modelId, getJson];
  throw new Error("Implement exercise 09.2 fetchModelCard");
}
