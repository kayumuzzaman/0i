import { readFileSync } from "node:fs";

export type Role = "system" | "user" | "assistant";
export type Message = { role: Role; content: string };
/** One format string per role (with `{content}`), an opening string and the string that opens the next reply. */
export type ChatTemplate = {
  name: string;
  bos: string;
  roles: Record<Role, string>;
  generation: string;
  special_tokens: string[];
};
export type ChatResult = {
  text: string;
  chunks: string[];
  tokens: number | null;
  doneReason: string | null;
  tokensPerSecond: number | null;
};
export interface ChatBackend {
  name: string;
  chat(messages: Message[]): Promise<ChatResult>;
}
export type LoadOptions = {
  dtype?: "fp32" | "fp16" | "q8" | "q4";
  device?: "webgpu" | "wasm";
};
/** The shape of a Transformers.js text-generation session, as the lab uses it. */
export interface BrowserModel {
  load(modelId: string, options?: LoadOptions): Promise<void>;
  generate(prompt: string): AsyncIterable<string>;
  unload(): void;
}
export type OllamaRequest = {
  model: string;
  messages: Message[];
  stream: true;
};
/** Sends the request and returns the response body as NDJSON lines. */
export type OllamaTransport = (request: OllamaRequest) => Promise<string[]>;

const DATA = "../../../../assets/data/";
function dataFile(name: string): string {
  return readFileSync(new URL(DATA + name, import.meta.url), "utf8");
}
/** Read the object a classic-script data file assigns to `window.NAME = {...};`. */
function windowObject<T>(name: string): T {
  const text = dataFile(name);
  return JSON.parse(
    text.slice(
      text.indexOf("{", text.indexOf("window.")),
      text.lastIndexOf("}") + 1,
    ),
  ) as T;
}

export function loadTemplates(): Record<string, ChatTemplate> {
  return windowObject<{ templates: Record<string, ChatTemplate> }>(
    "chapter09-chat-templates.js",
  ).templates;
}

export type QuantisationData = {
  model: string;
  onnx_files: { dtype: string; file: string; bytes: number }[];
  weight_fraction_of_bf16: Record<string, [number, number]>;
};
export function quantisationData(): QuantisationData {
  return windowObject<QuantisationData>("chapter09-quantisation.js");
}

const recording = JSON.parse(dataFile("chapter09-recording.json")) as {
  provenance: string;
  messages: Message[];
  ollama_lines: string[];
  browser_chunks: string[];
};
export const PROVENANCE = recording.provenance;
export const RECORDED_MESSAGES: Message[] = recording.messages;
/** The local model for the live Ollama run: the same pin as Chapter 5 (fact ollama-lab-model). */
export const PINNED_OLLAMA_MODEL = "llama3.2:1b";

/** Replays the recorded Ollama stream, and only for the recorded conversation. Makes no network call. */
export const recordedOllamaTransport: OllamaTransport = async (request) => {
  if (JSON.stringify(request.messages) !== JSON.stringify(recording.messages)) {
    throw new Error(
      "no recording for these messages; start Ollama and run with LIVE=1 BACKEND=ollama",
    );
  }
  return [...recording.ollama_lines];
};

/** A stand-in for Transformers.js that replays recorded chunks and logs what it was asked. */
export class RecordedBrowserModel implements BrowserModel {
  loads: { modelId: string; options?: LoadOptions }[] = [];
  prompts: string[] = [];
  unloads = 0;
  private ready = false;
  async load(modelId: string, options?: LoadOptions): Promise<void> {
    this.loads.push({ modelId, options });
    this.ready = true;
  }
  async *generate(prompt: string): AsyncIterable<string> {
    if (!this.ready) throw new Error("model is not loaded");
    this.prompts.push(prompt);
    for (const chunk of recording.browser_chunks) yield chunk;
  }
  unload(): void {
    this.ready = false;
    this.unloads += 1;
  }
}

/** Live path: needs a running Ollama (`ollama serve`) and the model pulled. Only used with LIVE=1. */
export function liveOllamaTransport(
  baseUrl = "http://127.0.0.1:11434",
): OllamaTransport {
  return async (request) => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(120000),
        redirect: "error",
      });
    } catch {
      throw new Error(
        `cannot reach ${new URL(baseUrl).host}; start Ollama (ollama serve) and pull ${request.model}`,
      );
    }
    if (!response.ok)
      throw new Error(
        `HTTP ${response.status} from Ollama; is ${request.model} pulled?`,
      );
    return (await response.text()).split("\n");
  };
}

/** WebGPU detection as MDN recommends: check `navigator.gpu`, then ask for an adapter. */
export async function pickDevice(nav: {
  gpu?: { requestAdapter(): Promise<unknown> };
}): Promise<"webgpu" | "wasm"> {
  if (!nav.gpu) return "wasm";
  try {
    return (await nav.gpu.requestAdapter()) ? "webgpu" : "wasm";
  } catch {
    return "wasm";
  }
}
