import { spawn } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type Kind = "ex" | "lab" | "capstone" | "project";
export type Args = { kind: Kind; id: string; solution: boolean };

export class UsageError extends Error {
  override name = "UsageError";
}

const ID: Record<Kind, RegExp> = {
  ex: /^[0-9]{2}\.[0-9]$/,
  lab: /^[0-9]{2}$/,
  capstone: /^[0-7]$/,
  project: /^[A-H]$/,
};
const USAGE: Record<Kind, string> = {
  ex: "usage: pnpm ex NN.K [--solution]",
  lab: "usage: pnpm lab NN [--solution]",
  capstone: "usage: pnpm capstone 0..7 [--solution]",
  project: "usage: pnpm project A..H [--solution]",
};
const FOLDER: Record<Kind, string> = {
  ex: "exercises",
  lab: "labs",
  capstone: "capstone",
  project: "projects",
};
/** A part project's letter and its folder (the page slug in data/book.json). */
const PROJECTS: Record<string, string> = {
  A: "a-chatbot",
  B: "b-triage",
  C: "c-docs-qa",
  D: "d-research-agent",
  E: "e-coding-agent",
  F: "f-voice-assistant",
  G: "g-distil-and-serve",
  H: "h-chatbot-to-production",
};
const NOUN: Record<Kind, string> = {
  ex: "exercise",
  lab: "lab",
  capstone: "capstone",
  project: "project",
};
const TS_ROOT = fileURLToPath(new URL("..", import.meta.url));

function isKind(kind: string): kind is Kind {
  return Object.hasOwn(ID, kind);
}

export function parseArgs(kind: Kind, argv: string[]): Args {
  if (!isKind(kind)) throw new UsageError("expected ex|lab|capstone|project");
  const solution = argv.includes("--solution");
  const rest = argv.filter((a) => a !== "--solution");
  const id = rest[0];
  if (
    argv.length !== (solution ? 2 : 1) ||
    rest.length !== 1 ||
    id === undefined ||
    !ID[kind].test(id)
  ) {
    throw new UsageError(USAGE[kind]);
  }
  return { kind, id, solution };
}

export function resolveTarget(
  root: string,
  a: Args,
): { testsDir: string; targetDir: string } {
  // Validate even callers of the exported API; never let an id become a path.
  parseArgs(a.kind, [a.id, ...(a.solution ? ["--solution"] : [])]);
  const base = resolve(root, FOLDER[a.kind]);
  if (a.kind === "capstone") {
    return {
      testsDir: join(base, "tests", `v${a.id}`),
      targetDir: join(base, a.solution ? `v${a.id}` : "mine"),
    };
  }
  const folder = a.kind === "project" ? (PROJECTS[a.id] as string) : a.id;
  return {
    testsDir: join(base, folder, "tests"),
    targetDir: join(base, folder, a.solution ? "solution" : "starter"),
  };
}

function containedDirectory(root: string, dir: string): boolean {
  const rel = relative(realpathSync(root), realpathSync(dir));
  return (
    statSync(dir).isDirectory() &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
}

export async function run(
  a: Args,
  root: string = TS_ROOT,
  stdio: "inherit" | "ignore" = "inherit",
): Promise<number> {
  let testsDir: string;
  let targetDir: string;
  try {
    ({ testsDir, targetDir } = resolveTarget(root, a));
    if (!existsSync(testsDir) || !existsSync(targetDir)) {
      console.error(`No ${NOUN[a.kind]} ${a.id} in code/ts/${FOLDER[a.kind]}`);
      return 2;
    }
    if (
      !containedDirectory(root, testsDir) ||
      !containedDirectory(root, targetDir)
    ) {
      throw new UsageError(
        "tests and target must be directories inside code/ts",
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  const vitest = join(root, "node_modules", "vitest", "vitest.mjs");
  try {
    const child = spawn(
      process.execPath,
      [
        vitest,
        "run",
        "--config",
        "vitest.target.config.ts",
        relative(root, testsDir),
      ],
      { cwd: root, stdio, env: { ...process.env, BOOK_TARGET: targetDir } },
    );
    return await new Promise<number>((resolveExit) => {
      child.on("error", () => resolveExit(1));
      child.on("close", (code) => resolveExit(code ?? 1));
    });
  } catch {
    return 1;
  }
}

async function main(): Promise<void> {
  const [kind, ...rest] = process.argv.slice(2);
  if (!kind || !isKind(kind)) {
    console.error(
      "usage: tsx scripts/run.ts ex|lab|capstone|project ID [--solution]",
    );
    process.exit(2);
  }
  try {
    process.exit(await run(parseArgs(kind, rest)));
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(e.message);
      process.exit(2);
    }
    throw e;
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return (
      pathToFileURL(realpathSync(entry)).href ===
      pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href
    );
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  await main();
}
