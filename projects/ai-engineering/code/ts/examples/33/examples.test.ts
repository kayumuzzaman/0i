import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  forget,
  LineageRegistry,
  seed,
  subjectRef,
  sweep,
} from "./deletion.ts";
import { audit, biasedModel, fairModel, offsettingModel } from "./fairness.ts";
import { detect, luhnValid, pseudonym, ssnValid } from "./redaction.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });
const recorded = (name: string, lang: "ts" | "py") =>
  readFileSync(
    new URL(`../../../${lang}/examples/33/${name}.txt`, import.meta.url),
    "utf8",
  );

describe("Chapter 33 examples", () => {
  it("match their recordings and the Python track", () => {
    const cases: [string, string, string | undefined][] = [
      ["redaction-detect", "redaction", "detect"],
      ["redaction-pseudonymise", "redaction", "pseudonymise"],
      ["redaction-measure", "redaction", "measure"],
      ["deletion-lineage", "deletion", "lineage"],
      ["deletion-forget", "deletion", "forget"],
      ["deletion-retention", "deletion", "retention"],
      ["fairness", "fairness", undefined],
    ];
    for (const [txt, file, section] of cases) {
      const args = [`examples/33/${file}.ts`, ...(section ? [section] : [])];
      expect(run(args)).toBe(recorded(txt, "ts"));
      expect(recorded(txt, "ts")).toBe(recorded(txt, "py"));
    }
  });

  it("redacts shaped data and keeps look-alikes", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(luhnValid("4000123412341235")).toBe(false);
    expect(ssnValid("219-09-9999")).toBe(true);
    expect(ssnValid("000-12-3456")).toBe(false);
    const r = detect(
      "mail a@b.example, SSN 666-12-3456, card 4111-1111-1111-1111",
    );
    expect(r.text).toBe("mail <EMAIL>, SSN 666-12-3456, card <CARD>");
    // a key may hold dashes and underscores after its prefix
    expect(detect("key sk-ant-api03-Ab_cd-0123456789xyz!").text).toBe(
      "key <API_KEY>!",
    );
  });

  it("gives the same pseudonym for the same value and key only", () => {
    const f = { type: "EMAIL", value: "dana@acme.example" };
    expect(pseudonym("k", f)).toBe(
      pseudonym("k", { ...f, value: "DANA@acme.example" }),
    );
    expect(pseudonym("k", f)).not.toBe(pseudonym("k2", f));
    expect(pseudonym("k", f)).toMatch(/^<EMAIL_[0-9a-f]{12}>$/);
  });

  it("forgets one user everywhere it can, and says what it could not", () => {
    const reg = seed();
    const receipt = forget(reg, "u-77192", "key", "2026-12-27");
    expect(receipt.subjectRef).toBe(subjectRef("key", "u-77192"));
    expect(JSON.stringify(receipt)).not.toContain("u-77192");
    expect(receipt.complete).toBe(false); // the provider's copy expires on its own schedule
    expect(receipt.lines.find((l) => l.store === "provider.logs")?.status).toBe(
      "expires by 2027-01-19",
    );
    for (const store of reg.stores.keys()) {
      if (store !== "provider.logs")
        expect(reg.count(store, "u-77192")).toBe(0);
    }
    expect(reg.count("postgres.messages", "u-10001")).toBe(1);
    // on the last day the provider may still hold the copy; the day after, it is gone
    sweep(reg, "2027-01-19");
    expect(forget(reg, "u-77192", "key", "2027-01-19").complete).toBe(false);
    sweep(reg, "2027-01-20");
    expect(forget(reg, "u-77192", "key", "2027-01-20").complete).toBe(true);
  });

  it("refuses writes to stores outside the registry and sweeps expired rows", () => {
    expect(() =>
      new LineageRegistry().write("nowhere", {
        id: "x",
        userId: "u",
        createdAt: "2026-01-01",
      }),
    ).toThrow("not in the lineage registry");
    const removed = sweep(seed(), "2026-12-27");
    expect(removed.get("redis.sessions")).toBe(1);
    expect(removed.get("postgres.users")).toBe(0);
  });

  it("the pair count catches what the ratio hides", () => {
    expect(audit(fairModel).passed).toBe(true);
    expect(audit(biasedModel).ratio).toBeCloseTo(0.5);
    const off = audit(offsettingModel);
    expect(off.ratio).toBe(1);
    expect(off.flips).toBe(2);
    expect(off.passed).toBe(false);
  });
});
