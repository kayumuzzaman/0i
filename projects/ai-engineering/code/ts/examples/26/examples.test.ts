import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RealtimeVoicePipelineSimulator } from "./voice_pipeline.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Chapter 26 Examples: Realtime Voice Pipeline", () => {
  it("simulates realtime voice pipeline turn matching expected log output", () => {
    const pipeline = new RealtimeVoicePipelineSimulator({
      sampleRate: 24000,
      channels: 1,
    });
    const logs = pipeline.runTurn();

    const expectedTxt = fs.readFileSync(
      path.join(__dirname, "voice_pipeline.txt"),
      "utf8",
    );
    expect(`${logs.join("\n")}\n`).toBe(expectedTxt);
  });
});
