import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseArgs, resolveTarget, run, UsageError } from "./run.ts";
import { load } from "./target.ts";

describe("parseArgs", () => {
  it("defaults to the starter", () => {
    expect(parseArgs("ex", ["05.1"])).toEqual({
      kind: "ex",
      id: "05.1",
      solution: false,
    });
  });

  it("rejects a malformed exercise id", () => {
    expect(() => parseArgs("ex", ["5.1"])).toThrow(UsageError);
    expect(() => parseArgs("ex", [])).toThrow(
      "usage: pnpm ex NN.K [--solution]",
    );
  });

  it("reads --solution for labs", () => {
    expect(parseArgs("lab", ["14", "--solution"])).toEqual({
      kind: "lab",
      id: "14",
      solution: true,
    });
  });

  it("rejects an exercise id for a lab", () => {
    expect(() => parseArgs("lab", ["05.1"])).toThrow(
      "usage: pnpm lab NN [--solution]",
    );
  });

  it("accepts capstone versions 0 to 7 only", () => {
    expect(parseArgs("capstone", ["3"])).toEqual({
      kind: "capstone",
      id: "3",
      solution: false,
    });
    expect(() => parseArgs("capstone", ["8"])).toThrow(
      "usage: pnpm capstone 0..7 [--solution]",
    );
  });

  it("accepts project letters A to H only", () => {
    expect(parseArgs("project", ["A", "--solution"])).toEqual({
      kind: "project",
      id: "A",
      solution: true,
    });
    expect(() => parseArgs("project", ["a"])).toThrow(
      "usage: pnpm project A..H [--solution]",
    );
    expect(() => parseArgs("project", ["I"])).toThrow(UsageError);
  });

  it("rejects extra arguments", () => {
    expect(() => parseArgs("ex", ["05.1", "--solution", "--solution"])).toThrow(
      UsageError,
    );
  });
});

describe("resolveTarget", () => {
  it("checks the reader's capstone copy or a reference version", () => {
    expect(
      resolveTarget("/r", { kind: "capstone", id: "3", solution: false }),
    ).toEqual({
      testsDir: "/r/capstone/tests/v3",
      targetDir: "/r/capstone/mine",
    });
    expect(
      resolveTarget("/r", { kind: "capstone", id: "3", solution: true })
        .targetDir,
    ).toBe("/r/capstone/v3");
  });

  it("maps a project letter to its folder", () => {
    expect(
      resolveTarget("/r", { kind: "project", id: "A", solution: false }),
    ).toEqual({
      testsDir: "/r/projects/a-chatbot/tests",
      targetDir: "/r/projects/a-chatbot/starter",
    });
    expect(
      resolveTarget("/r", { kind: "project", id: "A", solution: true })
        .targetDir,
    ).toBe("/r/projects/a-chatbot/solution");
  });

  it("never turns an invalid id into a path", () => {
    expect(() =>
      resolveTarget("/r", { kind: "ex", id: "../x", solution: false }),
    ).toThrow(UsageError);
  });
  it("points at the starter or the solution", () => {
    expect(
      resolveTarget("/r", { kind: "ex", id: "05.1", solution: false }),
    ).toEqual({
      testsDir: "/r/exercises/05.1/tests",
      targetDir: "/r/exercises/05.1/starter",
    });
    expect(
      resolveTarget("/r", { kind: "lab", id: "14", solution: true }),
    ).toEqual({
      testsDir: "/r/labs/14/tests",
      targetDir: "/r/labs/14/solution",
    });
  });
});

describe("run", () => {
  it("fails against the starter", async () => {
    expect(
      await run(
        { kind: "ex", id: "00.1", solution: false },
        process.cwd(),
        "ignore",
      ),
    ).not.toBe(0);
  }, 60_000);

  it("passes against the solution", async () => {
    expect(
      await run(
        { kind: "ex", id: "00.1", solution: true },
        process.cwd(),
        "ignore",
      ),
    ).toBe(0);
  }, 60_000);

  it("returns 2 for a missing exercise", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await run({ kind: "ex", id: "09.9", solution: false })).toBe(2);
      expect(err).toHaveBeenCalledWith("No exercise 09.9 in code/ts/exercises");
    } finally {
      err.mockRestore();
    }
  });
});

describe("run, projects", () => {
  it("returns 2 for a project that has no code yet", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const tmp = mkdtempSync(join(tmpdir(), "ai-eng-test-"));
    try {
      expect(
        await run({ kind: "project", id: "G", solution: false }, tmp),
      ).toBe(2);
      expect(err).toHaveBeenCalledWith("No project G in code/ts/projects");
    } finally {
      err.mockRestore();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("CLI entry point", () => {
  it("really runs main() when started as a process", () => {
    const r = spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/run.ts", "ex", "09.9"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
      },
    );
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("No exercise 09.9 in code/ts/exercises");
  }, 60_000);
});

describe("load", () => {
  it("throws a clear error when BOOK_TARGET is unset", async () => {
    const saved = process.env.BOOK_TARGET;
    delete process.env.BOOK_TARGET;
    try {
      await expect(load("index")).rejects.toThrow(
        new Error(
          "BOOK_TARGET is not set: run this through pnpm ex or pnpm lab",
        ),
      );
    } finally {
      if (saved !== undefined) process.env.BOOK_TARGET = saved;
    }
  });
});
