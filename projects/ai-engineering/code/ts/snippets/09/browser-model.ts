// biome-ignore-all format: the "shape" region is the exact signature shown in chapter 9
/**
 * Chapter 9, section 9.6: the browser-model shape from the page, plus a
 * recording-backed implementation so the snippet runs offline with no
 * WebGPU, no download and no browser.
 */
import { readFileSync } from "node:fs";

const DATA = new URL(
  "../../../../assets/data/chapter09-recording.json",
  import.meta.url,
);
const recording = JSON.parse(readFileSync(DATA, "utf8")) as {
  ollama_lines: string[];
};
const reply = recording.ollama_lines
  .map((line) => {
    const event = JSON.parse(line) as {
      done?: boolean;
      message?: { content?: string };
    };
    return event.done ? "" : (event.message?.content ?? "");
  })
  .join("");

// #region shape
interface BrowserModel {
  load(modelId: string, options?: { dtype?: "fp32" | "fp16" | "q8" | "q4"; device?: "webgpu" | "wasm" }): Promise<void>;
  generate(prompt: string): AsyncIterable<string>;
  unload(): void;
}
// #endregion shape

type LoadOptions = Parameters<BrowserModel["load"]>[1];

class RecordedBrowserModel implements BrowserModel {
  loaded = false;

  async load(_modelId: string, _options?: LoadOptions): Promise<void> {
    this.loaded = true;
  }

  async *generate(_prompt: string): AsyncIterable<string> {
    for (const character of reply) yield character;
  }

  unload(): void {
    this.loaded = false;
  }
}

const model: BrowserModel = new RecordedBrowserModel();
await model.load("onnx-community/Qwen2.5-0.5B-Instruct", {
  dtype: "q4",
  device: "webgpu",
});
let text = "";
for await (const chunk of model.generate(
  "In one sentence, what does quantisation do to a model?",
)) {
  text += chunk;
}
model.unload();
console.log(`EXAMPLE: ${text}`);
