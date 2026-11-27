import { readFileSync } from "node:fs";

export type Completion = { text: string; reason: string };
export type Request = {
  prompt: string;
  maxOutput: number;
  trial: number;
  temperature?: number;
};
type Environment = Record<string, string | undefined>;
type Transport = (
  url: string,
  body: object,
  headers: Record<string, string>,
) => Promise<unknown>;
const recording = JSON.parse(
  readFileSync(
    new URL(
      "../../../../assets/data/chapter05-recording.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  provenance: string;
  prompt: string;
  groups: Record<string, Completion[]>;
};
export const PROMPT = recording.prompt;
/**
 * The local model for the live Ollama route, pinned in this one place (mirrored by the
 * `ollama-lab-model` entry in data/facts.json). A small instruct model; the native
 * generate API documents logprobs/top_logprobs. Override with OLLAMA_MODEL.
 */
export const PINNED_OLLAMA_MODEL = "llama3.2:1b";
export const PROVENANCE = recording.provenance;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid response object");
  return value as Record<string, unknown>;
}

const post: Transport = async (url, body, headers) => {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
      redirect: "error",
    });
  } catch {
    throw new Error(
      `cannot reach ${new URL(url).host}; for Ollama, start it (ollama serve) and pull ${PINNED_OLLAMA_MODEL}`,
    );
  }
  if (!response.ok)
    throw new Error(
      `HTTP ${response.status}; check model capability and credentials`,
    );
  return response.json();
};

/** The model a live run will actually use for its backend; throws on a bad configuration. */
export function liveModel(env: Environment = process.env): string {
  if (env.BACKEND === "ollama") return env.OLLAMA_MODEL || PINNED_OLLAMA_MODEL;
  if (env.BACKEND === "openai") {
    if (!env.OPENAI_MODEL)
      throw new Error("set OPENAI_API_KEY and OPENAI_MODEL");
    return env.OPENAI_MODEL;
  }
  throw new Error("LIVE=1 requires BACKEND=ollama or BACKEND=openai");
}

/** Network is possible only with LIVE=1 and an explicit backend/model. No SDK needed. */
export async function complete(
  request: Request,
  env: Environment = process.env,
  transport: Transport = post,
): Promise<Completion> {
  if (
    !Number.isSafeInteger(request.maxOutput) ||
    request.maxOutput < 1 ||
    request.maxOutput > 256 ||
    !Number.isSafeInteger(request.trial) ||
    request.trial < 0 ||
    request.trial > 4 ||
    (request.temperature !== undefined &&
      (!Number.isFinite(request.temperature) ||
        request.temperature < 0 ||
        request.temperature > 2))
  ) {
    throw new Error(
      "invalid request: output 1..256, trial 0..4, temperature 0..2",
    );
  }
  if (env.LIVE !== "1") {
    const key =
      request.temperature === undefined
        ? "default"
        : String(request.temperature);
    const item = recording.groups[key]?.[request.trial];
    if (request.prompt !== PROMPT || !item)
      throw new Error(
        `no recording for this prompt/temperature; the free alternative is the local route: LIVE=1 BACKEND=ollama (model ${PINNED_OLLAMA_MODEL}), or keep LIVE unset (or LIVE=0) and use the lab prompt`,
      );
    return { ...item };
  }
  if (env.BACKEND === "ollama") {
    const data = record(
      await transport(
        "http://127.0.0.1:11434/api/generate",
        {
          model: liveModel(env),
          prompt: request.prompt,
          stream: false,
          options: {
            num_predict: request.maxOutput,
            ...(request.temperature === undefined
              ? {}
              : { temperature: request.temperature }),
          },
        },
        {},
      ),
    );
    if (data.done !== true || typeof data.response !== "string")
      throw new Error("incomplete Ollama envelope");
    return {
      text: data.response,
      reason:
        typeof data.done_reason === "string" ? data.done_reason : "unknown",
    };
  }
  if (env.BACKEND === "openai") {
    if (!env.OPENAI_API_KEY || !env.OPENAI_MODEL)
      throw new Error("set OPENAI_API_KEY and OPENAI_MODEL");
    if (request.temperature !== undefined)
      throw new Error("provider comparison uses defaults; omit temperature");
    const data = record(
      await transport(
        "https://api.openai.com/v1/chat/completions",
        {
          model: env.OPENAI_MODEL,
          messages: [{ role: "user", content: request.prompt }],
          max_completion_tokens: request.maxOutput,
          store: false,
        },
        { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
      ),
    );
    if (!Array.isArray(data.choices) || data.choices.length !== 1)
      throw new Error("missing choice");
    const choice = record(data.choices[0]);
    const message = record(choice.message);
    if (typeof message.refusal === "string" && message.refusal)
      return { text: "", reason: "refusal" };
    return {
      text: typeof message.content === "string" ? message.content : "",
      reason:
        typeof choice.finish_reason === "string"
          ? choice.finish_reason
          : "unknown",
    };
  }
  throw new Error("LIVE=1 requires BACKEND=ollama or BACKEND=openai");
}
