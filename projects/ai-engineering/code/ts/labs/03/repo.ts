import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** A repository as the scorer sees it: file paths (POSIX, relative, sorted) and a reader. */
export type RepoView = {
  files: readonly string[];
  read(path: string): string | undefined;
};

/** An in-memory repository, for tests. */
export function repoFromFiles(contents: Record<string, string>): RepoView {
  const files = Object.keys(contents).sort();
  return {
    files,
    read: (path) =>
      Object.hasOwn(contents, path) ? contents[path] : undefined,
  };
}

/** Every regular file under `root`, hidden folders included, read as UTF-8 text. */
export function repoFromDir(root: string): RepoView {
  const contents: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile())
        contents[relative(root, path).split(sep).join("/")] = readFileSync(
          path,
          "utf8",
        );
    }
  };
  walk(root);
  return repoFromFiles(contents);
}
