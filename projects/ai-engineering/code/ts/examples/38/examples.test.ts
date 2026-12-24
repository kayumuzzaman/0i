import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LoreRagPipeline } from "./lore_rag.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 38 Example: Lore RAG Pipeline", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("lore_rag.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/38/lore_rag.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/38/lore_rag.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("enforces team boundary and access group filtering", () => {
    const pipeline = new LoreRagPipeline();
    const docs = pipeline.filterAndRetrieve("platform", ["eng"], "Kafka");
    expect(docs).toHaveLength(1);
    expect(docs[0].id).toBe("doc_kafka_01");

    // Marketing team should not see platform docs
    const mktDocs = pipeline.filterAndRetrieve("marketing", ["eng"], "Kafka");
    expect(mktDocs).toHaveLength(1);
    expect(mktDocs[0].teamId).toBe("marketing");
  });

  it("synthesizes valid citations for all retrieved documents", () => {
    const pipeline = new LoreRagPipeline();
    const docs = pipeline.filterAndRetrieve(
      "platform",
      ["eng", "infra"],
      "Kafka",
    );
    const answer = pipeline.synthesizeAnswer("Kafka", docs);
    expect(answer).toContain("[doc_kafka_01]");
    expect(answer).toContain("[doc_runbook_04]");
  });

  it("does not claim to run an embedding model", () => {
    const output = readFileSync(
      new URL("lore_rag.txt", import.meta.url),
      "utf8",
    );
    expect(output).not.toContain("Embedding Query with ONNX");
    expect(output).toContain("no model runs");
  });
});
