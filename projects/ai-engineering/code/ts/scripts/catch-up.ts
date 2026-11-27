/**
 * `pnpm capstone-catch-up N`: copy the reference version N into capstone/mine.
 *
 * This is the reader's catch-up command. Every version after v0 is cumulative, so a
 * copy of vN is a working vN working copy with all earlier capabilities intact.
 */
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TS_ROOT = fileURLToPath(new URL("..", import.meta.url));

export class CatchUpError extends Error {
  override name = "CatchUpError";
}

function contained(root: string, path: string): boolean {
  const rel = relative(realpathSync(root), realpathSync(path));
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Copy all source files of a reference version into the reader's working copy. */
export function catchUp(version: string, root: string = TS_ROOT): string {
  if (!/^[1-7]$/.test(version)) {
    throw new CatchUpError("usage: pnpm capstone-catch-up 1..7");
  }
  const source = resolve(root, "capstone", `v${version}`);
  const target = resolve(root, "capstone", "mine");
  if (!existsSync(source) || !contained(root, source)) {
    throw new CatchUpError(
      `No reference version v${version} in code/ts/capstone`,
    );
  }
  if (!contained(root, target)) {
    throw new CatchUpError("the working copy must be inside code/ts/capstone");
  }
  mkdirSync(target, { recursive: true });
  const names = readdirSync(source).filter((name) => !name.startsWith("."));
  for (const name of readdirSync(target)) {
    if (!names.includes(name)) {
      const stale = join(target, name);
      if (lstatSync(stale).isDirectory())
        rmSync(stale, { recursive: true, force: true });
      else rmSync(stale, { force: true });
    }
  }
  for (const name of names) {
    const from = join(source, name);
    const to = join(target, name);
    if (!contained(root, from))
      throw new CatchUpError("source file escapes code/ts");
    if (lstatSync(from).isDirectory()) {
      rmSync(to, { recursive: true, force: true });
      cpSync(from, to, { recursive: true });
    } else {
      cpSync(from, to);
    }
  }
  return target;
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
  try {
    const target = catchUp(process.argv[2] ?? "");
    console.log(`Copied capstone v${process.argv[2]} into ${target}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
}
