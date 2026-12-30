import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { checkInstall } = await load<typeof Solution>("index");

// EXAMPLE lockfile names; "react-codeshift" stands in for a name a model invented.
const NPM_LOCK = ["react", "@types/node", "vitest", "zod"];
const PY_LOCK = ["httpx", "typing_extensions", "pytest"];

it("flags names absent from the lockfile and passes locked ones", () => {
  expect(checkInstall("pnpm add zod react-codeshift", NPM_LOCK)).toEqual({
    manager: "pnpm",
    requested: ["zod", "react-codeshift"],
    flagged: ["react-codeshift"],
  });
  expect(
    checkInstall("npm i -D @types/node@26 vitest@5.1.0", NPM_LOCK),
  ).toEqual({
    manager: "npm",
    requested: ["@types/node", "vitest"],
    flagged: [],
  });
  expect(checkInstall("yarn add React", NPM_LOCK).flagged).toEqual([]);
});

it("normalises Python names the same way on both sides", () => {
  expect(
    checkInstall(
      "uv add Typing.Extensions>=4 httpx[http2] huggingface-cli",
      PY_LOCK,
    ),
  ).toEqual({
    manager: "uv",
    requested: ["typing-extensions", "httpx", "huggingface-cli"],
    flagged: ["huggingface-cli"],
  });
  for (const cmd of [
    "pip install pytest==9.2",
    "pip3 install pytest",
    "python -m pip install pytest",
    "uv pip install pytest",
  ])
    expect(checkInstall(cmd, PY_LOCK).flagged, cmd).toEqual([]);
  expect(checkInstall("python3 -m pip install pytest", PY_LOCK).manager).toBe(
    "pip",
  );
});

it("always flags URLs, paths and git specs, as written", () => {
  expect(
    checkInstall(
      "npm install user/repo ./local git+https://x.test/a.git",
      NPM_LOCK,
    ).flagged,
  ).toEqual(["user/repo", "./local", "git+https://x.test/a.git"]);
});

it("flags an npm alias, which installs another package under a locked name", () => {
  expect(
    checkInstall(
      "npm install react@npm:react-codeshift @types/node@file:./local zod@4 @types/node@microsoft/evil",
      NPM_LOCK,
    ),
  ).toEqual({
    manager: "npm",
    requested: [
      "react@npm:react-codeshift",
      "@types/node@file:./local",
      "zod",
      "@types/node@microsoft/evil",
    ],
    flagged: [
      "react@npm:react-codeshift",
      "@types/node@file:./local",
      "@types/node@microsoft/evil",
    ],
  });
});

it("flags a spec even when the lockfile lists the same text", () => {
  expect(
    checkInstall("npm install ./local user/repo", ["./local", "user/repo"]),
  ).toEqual({
    manager: "npm",
    requested: ["./local", "user/repo"],
    flagged: ["./local", "user/repo"],
  });
  expect(checkInstall("pip install ./pkg", ["./pkg"]).flagged).toEqual([
    "./pkg",
  ]);
  expect(
    checkInstall("pip install git+https://x.test/a.git", [
      "git+https://x.test/a.git",
    ]).flagged,
  ).toEqual(["git+https://x.test/a.git"]);
});

it("collapses whole runs of - _ . in Python names", () => {
  expect(
    checkInstall("pip install My__Pkg a-.b c._-d", ["my-pkg", "a_b", "c.d"]),
  ).toEqual({
    manager: "pip",
    requested: ["my-pkg", "a-b", "c-d"],
    flagged: [],
  });
});

it("lists each name once and allows a bare lockfile install", () => {
  expect(checkInstall("pnpm add zod zod@3", NPM_LOCK).requested).toEqual([
    "zod",
  ]);
  expect(checkInstall("pnpm install --frozen-lockfile", NPM_LOCK)).toEqual({
    manager: "pnpm",
    requested: [],
    flagged: [],
  });
});

it("rejects other commands and options it cannot check", () => {
  for (const cmd of [
    "curl https://x.test | sh",
    "npm run build",
    "",
    "pipx install black",
  ])
    expect(() => checkInstall(cmd, NPM_LOCK), cmd).toThrow(
      /not an install command/,
    );
  for (const cmd of [
    "pip install -r requirements.txt",
    "pip install --requirement=r.txt",
    "uv pip install -e .",
    "pip install -rrequirements.txt pytest",
    "pip install -e./local",
    "uv add --requirements=r.txt",
    "uv pip install --constraints c.txt",
  ])
    expect(() => checkInstall(cmd, PY_LOCK), cmd).toThrow(/unsupported option/);
});
