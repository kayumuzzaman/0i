import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 20.2: Shared Context Scratchpad", () => {
  it("stores and retrieves key-value context across agents", () => {
    const pad = new exMod.SharedScratchpad();
    pad.setKey("current_schema", "CREATE TABLE users (id SERIAL PRIMARY KEY);");
    expect(pad.getKey("current_schema")).toContain("CREATE TABLE users");
    expect(pad.getKey("unknown")).toBeUndefined();
  });

  it("appends attributed notes and renders formatted transcript", () => {
    const pad = new exMod.SharedScratchpad();
    pad.appendNote("Architect", "Propose schema migration");
    pad.appendNote("Security", "LGTM with index on id");

    const notes = pad.getNotes();
    expect(notes.length).toBe(2);
    expect(notes[0]?.author).toBe("Architect");

    const transcript = pad.formatTranscript();
    expect(transcript).toBe(
      "[Architect] Propose schema migration\n[Security] LGTM with index on id",
    );
  });

  it("returns a copy of the notes", () => {
    const pad = new exMod.SharedScratchpad();
    pad.appendNote("Architect", "Propose schema migration");
    pad.getNotes().length = 0;
    expect(pad.getNotes().length).toBe(1);
  });
});
